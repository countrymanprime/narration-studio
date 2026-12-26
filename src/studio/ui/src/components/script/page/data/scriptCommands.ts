// The Script page's journalled commands, the mock's `state/commands/script.ts` over the host: marks and their
// threads (`MarksApi`), prep states (`ScriptPrepApi`), speakers and new Story Bible entries
// (`StoryBibleApi`). Each runs through `journal.act` with a label and the host command that takes it back, and reads what
// the inverse needs from the page's read cache first. A refusal is the host's own sentence and journals nothing. After each
// command and each undo the list it changed is read again.
//
// A change of type or of the opening text is made in place, and a deleted mark is put back whole, so a mark keeps its id and its replies their
// times (#4696).

import type { Mark, MarksApi, MarkThreadAuthor, ThreadMessage } from '../../../../api/contracts/marks';
import type { PronounceApi } from '../../../../studio/commands/pronounce';
import type { PrepState, ScriptPrepApi } from '../../../../api/contracts/scriptPrep';
import type { SpeakerAttribution, StoryBibleApi } from '../../../../api/contracts/storyBible';
import { apiErrorMessage } from '../../../../api/errorMessage';
import { headingName } from '../../../../chapterHeading';
import { chapterName, type ChapterNameInput } from '../../../../chapterName';
import type { Command, Journal, Result } from '../../../../studio/journal/createJournal';
import { attributeCueCommand } from '../../../../studio/commands/attributeCue';
import { named, type Named } from '../../../../studio/commands/named';
import { goneForGood } from '../../../../studio/commands/renames';
import type { ScriptData, ScriptList } from './scriptData';
import { clamp } from '../../../../clamp';
import { isolatedIfRtl } from '../../../../visibleText';

export type ScriptCommandEnv = {
  journal: Pick<Journal, 'act'>;
  marks: Pick<
    MarksApi,
    | 'marksList'
    | 'marksAdd'
    | 'marksRemove'
    | 'marksChange'
    | 'marksRestore'
    | 'marksReply'
    | 'marksEditMessage'
    | 'marksDeleteMessage'
    | 'marksRestoreMessage'
    | 'marksSetStatus'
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
  // The command itself goes to the journal, not a copy: a run may name the change once the host has answered (#4777).
  command.undo = undo
    ? async (value: R) => {
        const undone = await undo(value);
        await reload(env, ...lists);
        return undone;
      }
    : undefined;
  const result = await env.journal.act<R>(command);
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

/** The mark an earlier step named; the step is let go, with a sentence, once it is not there any more. */
async function stillThere(env: ScriptCommandEnv, id: string): Promise<Result<Mark>> {
  let mark = await markById(env, id);
  // The list on screen may be from before the change (its read is still out, or failed): the host says whether the mark is there, and a list
  // that cannot be read keeps the step.
  if (!mark) {
    const listed = await attempt(() => env.marks.marksList());
    if (!listed.ok) return listed;
    mark = listed.value.marks.find((row) => row.id === id);
  }
  return mark ? { ok: true, value: mark } : goneForGood(MARK_GONE);
}

/** What the narrator calls a kind of mark, as the list holds it now: read before the step, for the sentence said once the kind has gone. */
async function kindName(env: ScriptCommandEnv, key: string): Promise<string> {
  return isolatedIfRtl((await cached(env, 'marks'))?.types.find((type) => type.key === key)?.name ?? key);
}

/**
 * A step that needs a kind of mark the narrator has deleted can never run, nor one that would give a mark with no text back to a kind that now
 * asks a question: it is let go, with a sentence that names the kind (#4697). The host's list decides.
 */
async function kindThere(env: ScriptCommandEnv, key: string, sentences: { gone: string; asks?: string }): Promise<Result<null>> {
  const listed = await attempt(() => env.marks.marksList());
  if (!listed.ok) return listed;
  const kind = listed.value.types.find((type) => type.key === key);
  if (!kind) return goneForGood(sentences.gone);
  return sentences.asks && kind.asks ? goneForGood(sentences.asks) : { ok: true, value: null };
}

/** Runs an inverse on a mark that is still there. */
async function onMark<T>(env: ScriptCommandEnv, id: string, call: () => Promise<T>): Promise<Result<T>> {
  const there = await stillThere(env, id);
  return there.ok ? attempt(call) : there;
}

/* ---------- Marks ---------- */

/** The mark a change is about, by the words it covers; a note brought across with none is named by its chapter. */
function markName(env: ScriptCommandEnv, mark: Pick<Mark, 'quote' | 'chapterId'>, say: (theMark: string) => string): Named {
  // The list in hand only: a change never waits for a read to be named.
  const chapter = env.data.getState().chapters?.value?.find((row) => row.id === mark.chapterId);
  return named(mark.quote, (quoted) => say(`the mark on ${quoted}`), say(chapter ? `a mark in ${isolatedIfRtl(headingName(chapter))}` : 'a mark'));
}

/** Marks a range with a type, with a note or the question a query needs. Undo removes it. */
export async function addMark(env: ScriptCommandEnv, range: LineRange, type: string, text: string): Promise<Result<Done<Mark>>> {
  const kind = (await cached(env, 'marks'))?.types.find((row) => row.key === type);
  if (kind?.asks && !text.trim()) return refuse('query-text', 'Write the query first.');
  const touches = ['marks'];
  const typeName = isolatedIfRtl(kind?.name ?? type);
  const without = kind?.asks ? 'Added a query' : 'Added a mark';
  const command: Command<Mark> = {
    label: without,
    touches,
    async run() {
      const added = await attempt(() => env.marks.marksAdd(range.chapterId, range.paragraphId, range.start, range.end, type, text.trim()));
      if (added.ok) {
        touches[0] = `marks/${added.value.id}`;
        // The journal reads the name once the run has answered: the host's mark holds the words.
        Object.assign(
          command,
          named(added.value.quote, (quoted) => `Marked ${quoted} as ${typeName}`, without),
        );
      }
      return added;
    },
    undo: (mark) => onMark(env, mark.id, () => env.marks.marksRemove(mark.id)),
  };
  return journalled<Mark>(env, ['marks'], command);
}

type MarkChange = { type?: string; text?: string; status?: Mark['status'] };

/** Changes a mark's type or opening text in place, and resolves it again where it was resolved and the change left it open. */
async function change(env: ScriptCommandEnv, old: Mark, to: MarkChange): Promise<Result<Mark>> {
  const changed = await attempt(() => env.marks.marksChange(old.id, to.type ?? old.type, to.text ?? old.text));
  if (!changed.ok) return changed;
  const status = 'status' in to ? to.status : old.status;
  return status === 'resolved' && changed.value.status === 'open' ? attempt(() => env.marks.marksSetStatus(old.id, 'resolved')) : changed;
}

/** Deletes a mark. Undo puts it back as it was, replies and times included. */
export async function removeMark(env: ScriptCommandEnv, id: string): Promise<Result<Done<null>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  const name = await kindName(env, old.type);
  return journalled<null>(env, ['marks'], {
    ...markName(env, old, (mark) => `Removed ${mark}`),
    touches: [`marks/${id}`],
    async run() {
      const removed = await attempt(() => env.marks.marksRemove(id));
      return removed.ok ? { ok: true, value: null } : removed;
    },
    async undo() {
      const kind = await kindThere(env, old.type, { gone: `The kind “${name}” was deleted, so the mark cannot come back.` });
      return kind.ok ? attempt(() => env.marks.marksRestore(old)) : kind;
    },
  });
}

/** The undo of a change in place: the mark as it now is, given the old type, text and status back. */
function changeBack(env: ScriptCommandEnv, old: Mark, name: string) {
  return async (): Promise<Result<Mark>> => {
    const now = await stillThere(env, old.id);
    if (!now.ok) return now;
    const kind = await kindThere(env, old.type, {
      gone: `The kind “${name}” was deleted, so the mark keeps its type.`,
      // Only a mark with no text has no question to ask.
      asks: old.text === '' ? `“${name}” now asks a question, so the change cannot be undone.` : undefined,
    });
    return kind.ok ? change(env, now.value, { type: old.type, text: old.text, status: old.status }) : kind;
  };
}

/** Changes a mark's type. A query keeps its thread either way; the host opens a mark whose new type asks. */
export async function setMarkType(env: ScriptCommandEnv, id: string, type: string): Promise<Result<Done<Mark>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  const to = await kindName(env, type);
  return journalled<Mark>(env, ['marks'], {
    ...markName(env, old, (mark) => `Changed ${mark} to ${to}`),
    touches: ['marks'],
    run: () => change(env, old, { type }),
    undo: changeBack(env, old, await kindName(env, old.type)),
  });
}

/** Adds a reply to the end of a mark's thread. Undo deletes it. */
export async function replyToMark(env: ScriptCommandEnv, id: string, who: MarkThreadAuthor, text: string): Promise<Result<Done<Mark>>> {
  const on = await markById(env, id);
  return journalled<Mark>(env, ['marks'], {
    ...(on ? markName(env, on, (mark) => `Replied to ${mark}`) : { label: 'Replied in a thread' }),
    touches: [`marks/${id}`],
    run: () => attempt(() => env.marks.marksReply(id, who, text)),
    undo: (mark) => onMark(env, id, () => env.marks.marksDeleteMessage(id, mark.thread.length - 1)),
  });
}

/** Changes the text of a message: a reply in place, the opening message (index -1) by a replacement. Undo puts the old text back. */
export async function editMessage(
  env: ScriptCommandEnv,
  id: string,
  index: number,
  text: string,
  verb: 'Edited' | 'Deleted' = 'Edited',
): Promise<Result<Done<Mark>>> {
  const old = await markById(env, id);
  if (!old) return markGone();
  const name = markName(env, old, (mark) => `${verb} a message on ${mark}`);
  if (index < 0) {
    return journalled<Mark>(env, ['marks'], {
      ...name,
      touches: ['marks'],
      run: () => change(env, old, { text }),
      undo: changeBack(env, old, await kindName(env, old.type)),
    });
  }
  const before = old.thread[index];
  if (!before) return refuse('message-gone', 'That message is no longer there.');
  return journalled<Mark>(env, ['marks'], {
    ...name,
    touches: [`marks/${id}`],
    run: () => attempt(() => env.marks.marksEditMessage(id, index, text)),
    undo: () => onMark(env, id, () => env.marks.marksEditMessage(id, index, before.text)),
  });
}

/** Deletes a message: a reply (Undo restores it at its place), or the opening message's text (Undo puts it back). */
export async function deleteMessage(env: ScriptCommandEnv, id: string, index: number): Promise<Result<Done<unknown>>> {
  if (index < 0) return editMessage(env, id, -1, '', 'Deleted');
  const on = await markById(env, id);
  return journalled<ThreadMessage>(env, ['marks'], {
    ...(on ? markName(env, on, (mark) => `Deleted a message on ${mark}`) : { label: 'Deleted a message' }),
    touches: [`marks/${id}`],
    async run() {
      const deleted = await attempt(() => env.marks.marksDeleteMessage(id, index));
      return deleted.ok ? { ok: true, value: deleted.value.message } : deleted;
    },
    undo: (message) => onMark(env, id, () => env.marks.marksRestoreMessage(id, index, message)),
  });
}

/** Resolves or reopens a query; each is the other's undo. */
export async function setMarkStatus(env: ScriptCommandEnv, id: string, status: 'open' | 'resolved'): Promise<Result<Done<Mark>>> {
  const verb = status === 'resolved' ? 'Resolved' : 'Reopened';
  const on = await markById(env, id);
  return journalled<Mark>(env, ['marks'], {
    ...(on ? named(on.quote, (quoted) => `${verb} the query on ${quoted}`, `${verb} a query`) : { label: `${verb} a query` }),
    touches: [`marks/${id}`],
    run: () => attempt(() => env.marks.marksSetStatus(id, status)),
    undo: () => onMark(env, id, () => env.marks.marksSetStatus(id, status === 'resolved' ? 'open' : 'resolved')),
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

/** Confirms who speaks a quoted phrase. Undo puts the phrase back as it was, a suggestion as a suggestion (#4765). */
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
