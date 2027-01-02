import { useCallback, useEffect, useRef, useState } from 'react';
import type { DawCapabilities, DawResult } from '../../../api/contracts/daw';
import { overlay, pressError } from '../../../overlay/overlayService';
import { useCommand } from '../../../input/useCommand';
import { SaveTimeout, useUnsavedDrafts, withinSaveLimit, type StayingSave } from '../../../studio/drafts/unsavedDrafts';
import { useDawFileLinked } from '../../connection/dawFileLinked';
import { useDawCapabilities } from '../../../hooks/useDawCapabilities';
import type { DawClient } from '../../../ports/daw';
import { usePort } from '../../../ports/usePort';
import { shortened, stripBidi } from '../../../visibleText';

/** What the **Save in REAPER and read** button shows: whether a click is being answered. The answer itself is a toast. */
export interface SaveInDaw {
  saving: boolean;
  onSave: () => void;
}

/** The DAW has no way to save from the app (not built for it, or never will be), so no button is offered. A DAW that is merely not connected still gets one: its click answers why. */
export const canSaveFromApp = (caps: DawCapabilities | null): boolean => {
  const level = caps?.capabilities.save_project?.level;
  return level === 'supported' || level === 'experimental';
};

const NO_ANSWER = 'The DAW did not answer the save. Check that it is open, then try again.';
/** A port that answers nothing (a broken adapter) is the same refusal as one that never answers: the narrator is told, never left with no toast. */
const NO_ANSWER_RESULT: DawResult = { ok: false, changed: false, message: NO_ANSWER, undoSteps: 0, refused: NO_ANSWER };
const NOT_SAVED = 'The project was not saved.';
/** The host's own timeout is shorter (15 s); this is for a call that never comes back at all. */
export const SAVE_GIVES_UP_MS = 30_000;
/** A toast holds a sentence, not a page: a longer answer is cut so it cannot cover the header. */
const MAX_TOAST = 400;

// One save at a time for the whole app, and a page opened again while one is unanswered shows it as running and reads when it is done.
let inFlight: Promise<boolean> | null = null;
/** Mounted Editing pages: told when a save starts, whoever started it (the button or Ctrl+S), so each shows it running and reads when it is done. */
const watchers = new Set<(running: Promise<boolean>) => void>();

/** The sentence for a toast: words the narrator can read, never blank (bidi controls alone are not words), never longer than MAX_TOAST. */
const sayable = (text: string | undefined, fallback: string): string => {
  const words = stripBidi(text ?? '').replace(/\s/g, '') === '' ? fallback : (text as string).trim();
  return shortened(words, MAX_TOAST);
};

/** The DAW's answer still being waited for. */
let asking: Promise<DawResult> | null = null;

/** Starts the one save of the DAW project and answers what the DAW said; while one is unanswered, that one's answer. The Editing page is told. */
function askToSave(daw: DawClient): Promise<DawResult> {
  if (asking) return asking;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<DawResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, changed: false, message: NO_ANSWER, undoSteps: 0, refused: NO_ANSWER }), SAVE_GIVES_UP_MS);
  });
  // The async wrapper makes a synchronous throw from the port an error toast like any refusal, not an exception out of the key handler.
  const running = Promise.race([(async () => daw.saveProject())(), silent])
    .catch((): DawResult => ({ ok: false, changed: false, message: NO_ANSWER, undoSteps: 0, refused: NO_ANSWER }))
    .then((answer) => answer ?? NO_ANSWER_RESULT)
    .then((result) => {
      clearTimeout(timer);
      inFlight = null;
      asking = null;
      return result;
    });
  asking = running;
  const saved = running.then((result) => result.ok);
  inFlight = saved;
  watchers.forEach((watch) => watch(saved));
  return running;
}

/** The DAW's save alone, said in a toast on whichever page the narrator is (a second call while one is unanswered does nothing). */
function startSave(daw: DawClient): void {
  if (inFlight) return;
  void askToSave(daw).then((result) => {
    // One topic with Ctrl+S over a form: the newest save message is the one showing (#4617).
    if (result.ok) overlay.toast(sayable(result.message, 'Saved the project.'), { topic: SAVE_TOPIC });
    else overlay.toast(sayable(result.refused || result.message, NOT_SAVED), { ...pressError(result.code), topic: SAVE_TOPIC });
  });
}

/** How long Ctrl+S waits for the slower of the form and the DAW before it says what is done. */
const SAY_DONE_AFTER_MS = 2_000;
/** The topic of every save message, so the newest replaces the one before it. */
const SAVE_TOPIC = 'save';
/** Counts the Ctrl+S presses over forms: only the latest one speaks. */
let latestPress = 0;

const listed = (items: string[]): string => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The DAW's part of a Ctrl+S: saved, not saved and why, or no project to save (no error). */
type DawPart = { ok: boolean; why?: string; code?: string; unlinked?: boolean };

/** One message for the forms and the DAW together, the problem first (#4617, the council's table). A part not answered yet is left out. */
export function saveSentence(
  forms: readonly StayingSave[],
  daw: DawPart | undefined,
  dawName: string,
  notYet: readonly string[],
): { text: string; failed: boolean } {
  const saved = forms.filter((form) => !form.problem).map((form) => form.name);
  const failed = forms
    .filter((form) => form.problem)
    .map((form) => `${capital(form.name)} ${form.partly ? 'was saved, but' : 'was not saved:'} ${form.problem}`);
  // A form saved in part says only what of it was not: the DAW's success beside it would read as if that were saved too (#3447).
  const partly = forms.some((form) => form.partly);
  const project = `the project in ${dawName}`;
  const parts: string[] = [...failed];
  if (daw?.ok) {
    if (failed.length === 0) parts.push(`Saved ${listed([...saved, project])}.`);
    else parts.push(...(partly ? [] : [`${capital(project)} was saved.`]), ...(saved.length ? [`Saved ${listed(saved)}.`] : []));
  } else {
    if (daw && !daw.unlinked) parts.push(`${capital(project)} was not saved${failed.length ? ' either' : ''}: ${daw.why}`);
    if (saved.length) parts[failed.length ? 'push' : 'unshift'](`Saved ${listed(saved)}.`);
    if (daw?.unlinked) parts.push(`No ${dawName} project is linked.`);
  }
  const since = forms.some((form) => form.since?.()) ? ['What you typed since is not saved yet.'] : [];
  return { text: [...parts, ...since, ...notYet].join(' '), failed: failed.length > 0 || Boolean(daw && !daw.ok && !daw.unlinked) };
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Ctrl+S (Cmd+S on macOS), from any page: saves every open form that can be saved where it stands, and the DAW project, side by side (#3334, #4617). With
 * nothing typed it is the same save as the **Save in REAPER and read** button, with the same toast. Returns the save, for the jump menu's row.
 */
export function useSaveShortcut(): () => void {
  const daw = usePort('daw');
  const drafts = useUnsavedDrafts();
  const linked = useDawFileLinked();
  const { caps } = useDawCapabilities();
  const save = () => {
    const { saves, notYet } = drafts.saveStaying();
    if (saves.length === 0 && notYet.length === 0) return startSave(daw);
    // Each part keeps to one save at a time: a press while the DAW is out saves what is newly typed in a form and shares the DAW's answer.
    const press = (latestPress += 1);
    const dawName = caps?.daw ?? 'the DAW';
    const forms: StayingSave[] = [];
    let part: DawPart | undefined;
    const say = () => {
      if (press !== latestPress) return;
      const { text, failed } = saveSentence(forms, part, dawName, notYet);
      // With only the project to save, a DAW that is off refused the whole press: its dialog answers it. A form's own result is always said.
      const code = saves.length === 0 ? part?.code : undefined;
      overlay.toast(sayable(text, NOT_SAVED), { topic: SAVE_TOPIC, ...(failed ? pressError(code) : {}) });
    };
    const project =
      caps?.daw === 'REAPER' && linked === false
        ? Promise.resolve<DawPart>({ ok: false, unlinked: true })
        : askToSave(daw).then((result): DawPart => ({ ok: result.ok, why: sayable(result.refused || result.message, NOT_SAVED), code: result.code }));
    const slow = setTimeout(() => {
      if (part || forms.length > 0) say();
    }, SAY_DONE_AFTER_MS);
    void Promise.all([
      project.then((answer) => void (part = answer)),
      ...saves.map((one) =>
        withinSaveLimit(one)
          .catch((error: unknown): StayingSave => ({
            name: 'the open form',
            problem: error instanceof SaveTimeout ? 'the app is still waiting for an answer.' : 'the app could not save them.',
          }))
          .then((form) => void forms.push(form)),
      ),
    ]).then(() => {
      clearTimeout(slow);
      say();
    });
  };
  useCommand('project.save', save);
  return save;
}

/**
 * Saves the DAW project on the narrator's click and then reads the chapter again, so a take recorded since the last save is there to edit. It never runs
 * on its own. A refusal is an error toast (the button is back to idle, so the narrator can fix the cause and press it again); a save is a toast
 * saying what it wrote. Two clicks do not send two saves, also across a page left and opened again, and a call that never answers ends in a refusal.
 */
export function useSaveInDaw(onReread: () => void): SaveInDaw {
  const daw = usePort('daw');
  const [saving, setSaving] = useState(false);
  const live = useRef(true);
  const reread = useRef(onReread);
  reread.current = onReread;

  const follow = useCallback((running: Promise<boolean>) => {
    setSaving(true);
    void running.then((saved) => {
      if (!live.current) return;
      setSaving(false);
      if (saved) reread.current();
    });
  }, []);

  useEffect(() => {
    live.current = true;
    // A save started on a page the narrator has left is still running: show it, and read when it is done.
    if (inFlight) follow(inFlight);
    watchers.add(follow);
    return () => {
      live.current = false;
      watchers.delete(follow);
    };
  }, [follow]);

  const onSave = useCallback(() => startSave(daw), [daw]);

  return { saving, onSave };
}
