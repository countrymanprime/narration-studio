// The Script page's journalled commands, the mock's `state/commands/script.ts` over the host: marks and their
// threads (`MarksApi`), prep states (`ScriptPrepApi`), speakers and new Story Bible entries
// (`StoryBibleApi`). Each runs through `journal.act` with a label and the host command that takes it back, and reads what
// the inverse needs from the page's read cache first. A refusal is the host's own sentence and journals nothing. After each
// command and each undo the list it changed is read again.
//
// The host has no call that changes a mark's type or its opening text, so those two are a replacement: the mark is added
// again with the new value and its replies, resolved again if it was, and the old one removed. The replacement has a new id
// and the replies carry the time they were added again.

import type { Mark, MarksApi, MarkThreadAuthor, ThreadMessage } from '../../../../api/contracts/marks';
import type { PronounceApi } from '../../../../studio/commands/pronounce';
import type { PrepState, ScriptPrepApi } from '../../../../api/contracts/scriptPrep';
import type { SpeakerAttribution, StoryBibleApi } from '../../../../api/contracts/storyBible';
import { apiErrorMessage } from '../../../../api/errorMessage';
import { chapterName, type ChapterNameInput } from '../../../../chapterName';
import type { Command, Journal, Result } from '../../../../studio/journal/createJournal';
import { attributeCueCommand } from '../../../../studio/commands/attributeCue';
import { currentId, firstId, goneForGood, renamed } from '../../../../studio/commands/renames';
import type { ScriptData, ScriptList } from './scriptData';
import { clamp } from '../../../../clamp';
import { isolatedIfRtl } from '../../../../visibleText';

export type ScriptCommandEnv = {
  journal: Pick<Journal, 'act'>;
  marks: Pick<
    MarksApi,
    'marksList' | 'marksAdd' | 'marksRemove' | 'marksReply' | 'marksEditMessage' | 'marksDeleteMessage' | 'marksRestoreMessage' | 'marksSetStatus'
  >;
  scriptPrep: Pick<ScriptPrepApi, 'scriptPrepSetChapter'>;
  storyBible: Pick<StoryBibleApi, 'guideAttributeSpeakers' | 'guideCorrectCue' | 'guideRestoreCue' | 'guideCreate' | 'guideDelete' | 'guideRestoreSpeakers'> &
    PronounceApi;
  data: Pick<ScriptData, 'getState' | 'load' | 'loadCues'>;
  /** Says a change aloud (the overlay service's live region). */
  announce: (text: string) => void;
};

/** A range of one line: UTF-16 offsets into its text. */
export type LineRange = { chapterId: string; paragraphId: string; start: number; end: number };

/** What a journalled command answers: the host's value and the journal entry, for an Undo offer. */
export type Done<T> = { value: T; entryId: number | null };

export const PREP_LABELS: Record<PrepState, string> = { none: 'Not started', progress: 'In progress', prepped: 'Prepped' };
const PREP_ORDER: readonly PrepState[] = ['none', 'progress', 'prepped'];

const refuse = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });

/** Runs a host call and answers its result, or the host's sentence when it refuses. */
async function attempt<T>(call: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return refuse('host-refused', apiErrorMessage(error));
  }
}

/** A list a change touches: one of the page's lists, or the cues of the chapters held. */
type Touched = ScriptList | 'cues';

/** Reads the lists a change touched; a failed read is the cache's own error state, and the change stands. */
const reload = (env: ScriptCommandEnv, ...lists: Touched[]): Promise<void> =>
  Promise.all(lists.map((list) => (list === 'cues' ? env.data.loadCues() : env.data.load(list)))).then(() => undefined);

/** Runs the command through the journal, then reads the lists again; the inverse reads them again after an undo. */
async function journalled<R>(env: ScriptCommandEnv, lists: Touched[], command: Command<R>): Promise<Result<Done<R>>> {
  const undo = command.undo;
  const result = await env.journal.act<R>({
    ...command,
    undo: undo
      ? async (value: R) => {
          const undone = await undo(value);
          await reload(env, ...lists);
          return undone;
        }
      : undefined,
  });
  await reload(env, ...lists);
  return result.ok ? { ok: true, value: { value: result.value.value, entryId: result.value.id } } : result;
}

/** A list from the cache, read first when nothing has loaded it. */
async function cached<L extends 'marks' | 'prep' | 'entries'>(env: ScriptCommandEnv, list: L) {
  if (!env.data.getState()[list]?.value) await env.data.load(list);
  return env.data.getState()[list]?.value as NonNullable<ReturnType<ScriptData['getState']>[L]>['value'];
}

const MARK_GONE = 'That mark is no longer there.';
const markGone = (): Result<never> => refuse('mark-gone', MARK_GONE);

async function markById(env: ScriptCommandEnv, id: string): Promise<Mark | undefined> {
  return (await cached(env, 'marks'))?.marks.find((mark) => mark.id === id);
}

/** The mark an earlier step named, as it is called now; the step is let go, with a sentence, once it is not there any more. */
async function stillThere(env: ScriptCommandEnv, id: string): Promise<Result<Mark>> {
  const now = currentId(env.journal, id);
  let mark = await markById(env, now);
  // The list on screen may be from before the change (its read is still out, or failed): the host says whether the mark is there, and a list
  // that cannot be read keeps the step.
  if (!mark) {
    const listed = await attempt(() => env.marks.marksList());
    if (!listed.ok) return listed;
    mark = listed.value.marks.find((row) => row.id === now);
  }
  return mark ? { ok: true, value: mark } : goneForGood(MARK_GONE);
}

/** Runs an inverse on the mark under its current name. */
async function onMark<T>(env: ScriptCommandEnv, id: string, call: (now: string) => Promise<T>): Promise<Result<T>> {
  const there = await stillThere(env, id);
  return there.ok ? attempt(() => call(there.value.id)) : there;
}

const markKey = (env: ScriptCommandEnv, id: string) => `marks/${firstId(env.journal, id)}`;

/* ---------- Marks ---------- */

/** Marks a range with a type, with a note or the question a query needs. Undo removes it. */
export async function addMark(env: ScriptCommandEnv, range: LineRange, type: string, text: string): Promise<Result<Done<Mark>>> {
  const kind = (await cached(env, 'marks'))?.types.find((row) => row.key === type);
  if (kind?.asks && !text.trim()) return refuse('query-text', 'Write the query first.');
  const touches = ['marks'];
  return journalled<Mark>(env, ['marks'], {
    label: kind?.asks ? 'Added a query' : 'Added a mark',
    touches,
    async run() {
      const added = await attempt(() => env.marks.marksAdd(range.chapterId, range.paragraphId, range.start, range.end, type, text.trim()));
      if (added.ok) touches[0] = `marks/${added.value.id}`;
      return added;
    },
    undo: (mark) => onMark(env, mark.id, (now) => env.marks.marksRemove(now)),
  });
}

/** Adds a mark again with its replies (and resolved again if it was); a reply the host refuses removes the new mark again. */
type MarkChange = { type?: string; text?: string; status?: Mark['status'] };

async function rebuild(env: ScriptCommandEnv, old: Mark, change: MarkChange): Promise<Result<Mark>> {
  const added = await attempt(() => env.marks.marksAdd(old.chapterId, old.paragraphId, old.start, old.end, change.type ?? old.type, change.text ?? old.text));
  if (!added.ok) return added;
  let mark = added.value;
  for (const message of old.thread) {
    const replied = await attempt(() => env.marks.marksReply(mark.id, message.who, message.text));
    if (!replied.ok) {
      await attempt(() => env.marks.marksRemove(mark.id));
      return replied;
    }
    mark = replied.value;
  }
  const status = 'status' in change ? change.status : old.status;
  if (status === 'resolved' && mark.status === 'open') return attempt(() => env.marks.marksSetStatus(mark.id, 'resolved'));
  return { ok: true, value: mark };
}

/** Replaces a mark by a rebuilt one, then removes the old one. */
async function replace(env: ScriptCommandEnv, old: Mark, change: MarkChange): Promise<Result<Mark>> {
  const rebuilt = await rebuild(env, old, change);
  if (!rebuilt.ok) return rebuilt;
  const removed = await attempt(() => env.marks.marksRemove(old.id));
  if (!removed.ok) return removed;
  renamed(env.journal, old.id, rebuilt.value.id);
  return rebuilt;
}

/** Deletes a mark. Undo adds it back with its replies under a new id, so the entry is spent once undone. */
export async function removeMark(env: ScriptCommandEnv, id: string): Promise<Result<Done<null>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  return journalled<null>(env, ['marks'], {
    label: 'Removed a mark',
    touches: [markKey(env, id)],
    async run() {
      const removed = await attempt(() => env.marks.marksRemove(id));
      return removed.ok ? { ok: true, value: null } : removed;
    },
    async undo() {
      const rebuilt = await rebuild(env, old, {});
      if (rebuilt.ok) renamed(env.journal, id, rebuilt.value.id);
      return rebuilt;
    },
  });
}

/** The undo of a replacement: the mark as it now is, put back to the old values. */
function replaceBack(env: ScriptCommandEnv, old: Mark) {
  return async (current: Mark): Promise<Result<Mark>> => {
    const now = await stillThere(env, current.id);
    return now.ok ? replace(env, now.value, { type: old.type, text: old.text, status: old.status }) : now;
  };
}

/** Changes a mark's type. A query keeps its thread either way; the host opens a mark whose new type asks. */
export async function setMarkType(env: ScriptCommandEnv, id: string, type: string): Promise<Result<Done<Mark>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  return journalled<Mark>(env, ['marks'], {
    label: 'Changed the type of a mark',
    touches: ['marks'],
    run: () => replace(env, old, { type }),
    undo: replaceBack(env, old),
  });
}

/** Adds a reply to the end of a mark's thread. Undo deletes it. */
export async function replyToMark(env: ScriptCommandEnv, id: string, who: MarkThreadAuthor, text: string): Promise<Result<Done<Mark>>> {
  return journalled<Mark>(env, ['marks'], {
    label: 'Replied in a thread',
    touches: [markKey(env, id)],
    run: () => attempt(() => env.marks.marksReply(id, who, text)),
    undo: (mark) => onMark(env, id, (now) => env.marks.marksDeleteMessage(now, mark.thread.length - 1)),
  });
}

/** Changes the text of a message: a reply in place, the opening message (index -1) by a replacement. Undo puts the old text back. */
export async function editMessage(env: ScriptCommandEnv, id: string, index: number, text: string): Promise<Result<Done<Mark>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  if (index < 0) {
    return journalled<Mark>(env, ['marks'], {
      label: 'Edited a message',
      touches: ['marks'],
      run: () => replace(env, old, { text }),
      undo: replaceBack(env, old),
    });
  }
  const before = old.thread[index];
  if (!before) return refuse('message-gone', 'That message is no longer there.');
  return journalled<Mark>(env, ['marks'], {
    label: 'Edited a message',
    touches: [markKey(env, id)],
    run: () => attempt(() => env.marks.marksEditMessage(id, index, text)),
    undo: () => onMark(env, id, (now) => env.marks.marksEditMessage(now, index, before.text)),
  });
}

/** Deletes a message: a reply (Undo restores it at its place), or the opening message's text (Undo puts it back). */
export async function deleteMessage(env: ScriptCommandEnv, id: string, index: number): Promise<Result<Done<unknown>>> {
  if (index < 0) return editMessage(env, id, -1, '');
  return journalled<ThreadMessage>(env, ['marks'], {
    label: 'Deleted a message',
    touches: [markKey(env, id)],
    async run() {
      const deleted = await attempt(() => env.marks.marksDeleteMessage(id, index));
      return deleted.ok ? { ok: true, value: deleted.value.message } : deleted;
    },
    undo: (message) => onMark(env, id, (now) => env.marks.marksRestoreMessage(now, index, message)),
  });
}

/** Resolves or reopens a query; each is the other's undo. */
export async function setMarkStatus(env: ScriptCommandEnv, id: string, status: 'open' | 'resolved'): Promise<Result<Done<Mark>>> {
  return journalled<Mark>(env, ['marks'], {
    label: status === 'resolved' ? 'Resolved a query' : 'Reopened a query',
    touches: [markKey(env, id)],
    run: () => attempt(() => env.marks.marksSetStatus(id, status)),
    undo: () => onMark(env, id, (now) => env.marks.marksSetStatus(now, status === 'resolved' ? 'open' : 'resolved')),
  });
}

/* ---------- Prep ---------- */

const prepOf = async (env: ScriptCommandEnv, chapterId: string): Promise<PrepState> =>
  (await cached(env, 'prep'))?.chapters.find((row) => row.chapterId === chapterId)?.state ?? 'none';

/** Sets a chapter's prep state and says "{chapter}: {state}"; the state it already has journals nothing. Undo sets the earlier state and says that. */
export async function setPrep(env: ScriptCommandEnv, chapter: ChapterNameInput & { id: string }, state: PrepState): Promise<Result<Done<PrepState>>> {
  const before = await prepOf(env, chapter.id);
  const said = (to: PrepState) => `${chapterName(chapter, 'short')}: ${PREP_LABELS[to]}`;
  const set = async (to: PrepState): Promise<Result<PrepState>> => {
    const stored = await attempt(() => env.scriptPrep.scriptPrepSetChapter(chapter.id, to));
    if (!stored.ok) return stored;
    env.announce(said(to));
    return { ok: true, value: stored.value.state };
  };
  if (state === before) return { ok: true, value: { value: before, entryId: null } };
  return journalled<PrepState>(env, ['prep'], { label: said(state), touches: [`scriptPrep/${chapter.id}`], run: () => set(state), undo: () => set(before) });
}

/** Steps a chapter's prep state along none, progress, prepped, stopping at either end; a step that changes nothing journals nothing. */
export async function stepPrep(env: ScriptCommandEnv, chapter: ChapterNameInput & { id: string }, delta: number): Promise<Result<Done<PrepState>>> {
  const current = await prepOf(env, chapter.id);
  const next = PREP_ORDER[clamp(PREP_ORDER.indexOf(current) + delta, 0, PREP_ORDER.length - 1)] ?? current;
  return next === current ? { ok: true, value: { value: current, entryId: null } } : setPrep(env, chapter, next);
}

/* ---------- Speakers and Story Bible entries ---------- */

/** Confirms who speaks a quoted phrase. Undo gives the phrase its earlier speaker (or none) back, as the narrator's correction. */
export async function confirmSpeaker(env: ScriptCommandEnv, cueId: string, entryId: string): Promise<Result<Done<null>>> {
  const cue = Object.values(env.data.getState().cues)
    .flatMap((held) => held.value ?? [])
    .find((row) => row.id === cueId);
  if (!cue) return refuse('cue-gone', 'That line is no longer in the Story Bible.');
  return journalled<null>(env, ['cues', 'entries'], attributeCueCommand(env.storyBible, cue, entryId));
}

/**
 * Finds who speaks the quoted lines, first run or re-run. The host fills only lines the narrator has not confirmed or edited, so a
 * confirmed line is never touched. A run that moved nothing journals nothing; otherwise Undo puts each moved line back to its earlier
 * suggestion (the host skips any line confirmed since).
 */
export async function attributeSpeakers(env: ScriptCommandEnv): Promise<Result<Done<SpeakerAttribution>>> {
  const ran = await attempt(() => env.storyBible.guideAttributeSpeakers());
  if (!ran.ok) return ran;
  const result = ran.value;
  if (result.previous.length === 0) {
    await reload(env, 'cues');
    return { ok: true, value: { value: result, entryId: null } };
  }
  return journalled<SpeakerAttribution>(env, ['cues'], {
    label: 'Attributed speakers',
    touches: ['storyBible/cues'],
    run: async () => ({ ok: true, value: result }),
    undo: () => attempt(() => env.storyBible.guideRestoreSpeakers(result.previous)),
  });
}

/**
 * Makes a Story Bible entry from a selected name, or finds the entry that already has it (ignoring case), which journals
 * nothing. Undo deletes the new entry.
 */
export async function createEntryFrom(env: ScriptCommandEnv, category: string, text: string): Promise<Result<Done<string> & { created: boolean }>> {
  const name = text.trim();
  if (!name) return refuse('entry-name', 'Select a name first.');
  const low = name.toLowerCase();
  const entries = (await cached(env, 'entries')) ?? [];
  const found = entries.find((entry) => entry.canonical_name.toLowerCase() === low || entry.aliases.some((alias) => alias.text.toLowerCase() === low));
  if (found) return { ok: true, value: { value: found.id, entryId: null, created: false } };
  const result = await journalled<string>(env, ['entries'], {
    label: `Added “${isolatedIfRtl(name)}” to the Story Bible`,
    touches: ['storyBible/entities'],
    run: () => attempt(() => env.storyBible.guideCreate(name, category, [])),
    undo: (id) => attempt(() => env.storyBible.guideDelete(id)),
  });
  return result.ok ? { ok: true, value: { ...result.value, created: true } } : result;
}
