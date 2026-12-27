import { useEffect, useRef, useState } from 'react';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { Button } from '../../primitives/Button';
import { Field } from '../../primitives/Field';
import { Select } from '../../primitives/Select';
import { IconButton } from '../../primitives/IconButton';
import { pickupTime, parseClock, PICKUP_LINE_MAX } from './pickupRows';
import { reasonSentence } from '../../../api/errorMessage';
import { useSharedSave, useUnsavedDraft } from '../../../studio/drafts/unsavedDrafts';

type Typed = { time: string; line: string; /** The chapter the line was typed for; null until something is typed or picked. */ chapter: string | null };
const NOTHING: Typed = { time: '', line: '', chapter: null };
type Problem = { field: 'time' | 'line'; text: string };

/**
 * What is typed in "Add a pickup", held by the table and not by the popover, which closes on a press outside or Escape: reopening shows it again, and leaving
 * Pickups with it asks (#3464). Only that question's Discard drops it.
 */
export function useAddPickup({
  chapterId,
  chapters,
  onAdd,
  onDone,
  open,
  onAsk,
  onRefused,
}: {
  chapterId: string;
  /** The chapters a line can go to: a line held for one that has left the manuscript goes to the chapter in view. */
  chapters: readonly { id: string }[];
  /** Adds the line; rejects with the host's words when it refuses. */
  onAdd: (chapterId: string, time: number, line: string) => Promise<unknown>;
  onDone: () => void;
  /** Whether the form is on screen. */
  open: boolean;
  /** The leave question is about to be put: the form closes, since a popover sits above it. */
  onAsk: () => void;
  /** Shows the form again, once the leave question has closed on a send that did not go through. */
  onRefused: () => void;
}) {
  const overlay = useOverlay();
  const [typed, setTyped] = useState<Typed>(NOTHING);
  const [busy, setBusy] = useState(false);
  /* What is wrong, said once: under the field it is about, which the popover holds (rule 7: one surface, never the toast as well), marks it invalid and describes it;
     typing in the field clears it. */
  const [problem, setProblem] = useState<Problem | null>(null);
  /* A send that failed with the form closed: it came from the leave question, and the form is shown once that has closed. */
  const refused = useRef(false);
  const refuse = (field: Problem['field'], text: string) => {
    setProblem({ field, text });
    refused.current = !shown.current;
    return false;
  };
  const latest = useRef(typed);
  latest.current = typed;
  // Read when a send fails, not when it started: a slow Add can still be out when the question closes the form and shares it.
  const shown = useRef(open);
  shown.current = open;
  const target = chapters.some((chapter) => chapter.id === typed.chapter) ? typed.chapter! : chapterId;

  const edit = (field: 'time' | 'line', value: string) => {
    setTyped((was) => {
      const next = { ...was, [field]: value };
      // Kept while the form is open, so clearing the line to retype it does not move it; `closed` lets an empty form start afresh.
      return { ...next, chapter: was.chapter ?? (next.time || next.line ? chapterId : null) };
    });
    if (problem?.field === field) setProblem(null);
  };

  /* One send at a time: a second Enter, or the leave question's Save while Add is being answered, shares the first's answer. */
  const submit = useSharedSave(async () => {
    const { time, line, chapter } = typed;
    if (!line.trim()) return refuse('line', 'Type the line first.');
    if ([...line.trim()].length > PICKUP_LINE_MAX) return refuse('line', `A line can be at most ${PICKUP_LINE_MAX} characters.`);
    const at = parseClock(time);
    if (at === null) return refuse('time', `Type the time like ${pickupTime(312)}.`);
    setProblem(null);
    setBusy(true);
    try {
      // A time is kept to the nearest second, as it is shown (owner, #3590), whether or not the box was left first.
      await onAdd(target, Math.round(at), line.trim());
      // Anything changed while the line was being added is not what was added: it stays, and so does the form.
      // The time box rewrites 5:12 as 00:05:12 when it is left, which may be while this is out: the same time is not new text.
      const now = latest.current;
      const seconds = parseClock(now.time);
      if (seconds !== null && Math.round(seconds) === Math.round(at) && now.line === line && now.chapter === chapter) {
        setTyped(NOTHING);
        onDone();
      }
      return true;
    } catch (error) {
      overlay.toast(reasonSentence(error), { tone: 'error' });
      refused.current = !shown.current;
      return false;
    } finally {
      setBusy(false);
    }
  });

  useUnsavedDraft('add-pickup', {
    notYet: 'The pickup is not added yet.',
    label: 'the pickup you are adding',
    brief: 'the new pickup',
    dirty: typed.time !== '' || typed.line.trim() !== '',
    save: submit,
    onAsk: () => {
      // A refusal left from an earlier question is over.
      refused.current = false;
      onAsk();
    },
    onStay: () => {
      if (!refused.current) return;
      refused.current = false;
      onRefused();
    },
    discard: () => {
      setTyped(NOTHING);
      setProblem(null);
    },
  });

  /* A closed form with nothing typed starts afresh: no old message under an empty box, and no chapter picked for a line never typed. */
  const closed = () => {
    setProblem(null);
    setTyped((was) => (was.time || was.line.trim() ? was : NOTHING));
  };

  return { typed, target, problem, busy, edit, pick: (chapter: string) => setTyped((was) => ({ ...was, chapter })), submit, closed };
}

/**
 * The popover form of "Add a pickup by hand" (mock `AddPickup`): the time in the recording and the line to re-record, for the chapter in view.
 * It refuses an empty line or an unusable time before anything is sent, saying so under that field only; a host refusal keeps what was typed and says why in a toast, and success closes the popover.
 */
export function AddPickup({
  form,
  chapterId,
  chapterName,
  chapters,
  everyChapter = false,
  onClose,
}: {
  form: ReturnType<typeof useAddPickup>;
  /** The chapter in view, and its name. */
  chapterId: string;
  chapterName: string;
  /** The chapters a line can go to. */
  chapters: readonly { id: string; name: string }[];
  /** The page shows every chapter, so the chapter is picked here. */
  everyChapter?: boolean;
  onClose: () => void;
}) {
  const { typed, target, problem, busy, edit, pick, submit } = form;
  // A line typed for one chapter keeps it when the page steps to another, and the list says which, so it is never added somewhere else unseen.
  // Once shown it stays until the popover closes: a list that left as the chapter in view was picked would drop the focus.
  const listed = useRef(false);
  listed.current ||= everyChapter || target !== chapterId;
  const choose = chapters.length > 1 && listed.current;
  // A refused send leaves the keyboard on the box it is about, whichever box Enter was pressed in (#4395).
  const fields = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (problem) fields.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);

  return (
    /* As wide as 18 rem, never wider than the window less the popover's margins (XPK-9). */
    <form
      ref={fields}
      className="flex w-[min(18rem,calc(100vw-3rem))] flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {/* A title and a way out, then where the line goes: the chapter is the target, not a heading (XPK-9, R3PK-5). */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.9375rem] font-semibold">Add a pickup</h2>
        <IconButton action="close" label="Close" size="sm" onClick={onClose} />
      </div>
      {choose ? (
        <Select label="Chapter" fullWidth value={target} onChange={pick} options={chapters.map((c) => ({ value: c.id, label: c.name }))} />
      ) : (
        <p className="m-0 text-[0.8125rem] text-[var(--text-muted)]">
          To <span className="font-semibold text-[var(--text)]">{chapterName}</span>
        </p>
      )}
      {/* Focus starts in the time, as before the popover had a Close ahead of it. */}
      <Field
        autoFocus
        label="Time in the recording"
        value={typed.time}
        onChange={(value) => edit('time', value)}
        /* The format, not a time: a sample such as 00:05:12 in the box's muted text reads as a value already typed. */
        placeholder="hh:mm:ss"
        /* A time such as 5:12 is shown as the form it is shown in (00:05:12), so the rewrite is seen and not silent. */
        onBlur={() => {
          const seconds = parseClock(typed.time);
          if (seconds !== null) edit('time', pickupTime(seconds));
        }}
        error={problem?.field === 'time' ? problem.text : undefined}
      />
      <Field
        label="Line to re-record"
        value={typed.line}
        onChange={(value) => edit('line', value)}
        placeholder="Start of the line"
        error={problem?.field === 'line' ? problem.text : undefined}
      />
      <Button type="submit" pending={busy}>
        Add pickup
      </Button>
    </form>
  );
}
