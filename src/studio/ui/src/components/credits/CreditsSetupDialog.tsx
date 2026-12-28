import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import type { CreditsSetupState, CreditValues, DetectedCandidate } from '../../types';
import { Button } from '../primitives/Button';
import { Checkbox } from '../primitives/Checkbox';
import { Dialog } from '../primitives/Dialog';
import { Field } from '../primitives/Field';
import type { Notify } from '../primitives/Toast';
import { plural } from '../../plural';
import { useOverlay } from '../../overlay/OverlayProvider';
import { confirmDiscard } from '../../studio/drafts/confirmDiscard';
import { SaveTimeout, withinSaveLimit } from '../../studio/drafts/unsavedDrafts';
import { createSetupSaves, SAVE_UNFINISHED, SETUP_SAVE_TOPIC, SetupSavesContext, type SetupValues } from './setupSaves';

// A DetectedCandidate's token is a credits.Values Go field name ("Title", "CopyrightHolder"), matching CreditsPanel's
// own map (detectedToken there goes the other way, lowerCamelCase to this form).
const CANDIDATE_LABELS: Record<string, string> = {
  Title: 'Title',
  Subtitle: 'Subtitle',
  Author: 'Author',
  Series: 'Series',
  BookNumber: 'Book Number',
  Copyright: 'Copyright',
  Year: 'Year',
  CopyrightHolder: 'Copyright Holder',
  Publisher: 'Publisher',
};

function humanList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// The caption under a prefilled field: its source, which of the manuscript's lines it came from (e.g.
// "From the title page, lines 1–3: AFTER / THE / APPLAUSE"), whether an all-capitals line was recased for the field
// and, for a low-confidence guess, "(check this)".
function candidateCaption(candidate: DetectedCandidate): string {
  let caption = `From ${candidate.source}`;
  if (candidate.lines && candidate.lines.length > 0) {
    caption += candidate.lines.length > 1 ? `, lines 1–${candidate.lines.length}: ${candidate.lines.join(' / ')}` : `, line 1: ${candidate.lines[0]}`;
    const allCapsLines = candidate.lines.every((line) => /[A-Z]/.test(line) && !/[a-z]/.test(line));
    if (allCapsLines && /[a-z]/.test(candidate.value)) caption += ' (recased)';
  }
  if (candidate.confidence === 'low') caption += ' (check this)';
  return caption;
}

/**
 * "Set up the credits": a
 * dialog shown once per project when `CreditsSetupState.needed` is true. Every field is prefilled from its detected
 * candidate and captioned with its source, so the narrator sees exactly what will be written before they write
 * it. Save fills only the
 * fields the narrator confirms (`creditsSetupSave` never replaces a value already set); "Not now" dismisses for this
 * session only, and "Don't ask for this project" dismisses until a Replace manuscript. It may be left while Save is out (#4497):
 * the save carries on, and `setupSaves` keeps the text until it succeeds.
 */
export function CreditsSetupDialog({
  state,
  onDone,
  onMoreFields,
  notify,
}: {
  state: CreditsSetupState;
  /** Called with the host's answer after any of the three actions, so the caller (the Production home) can drop the dialog. */
  onDone: (next: CreditsSetupState) => void;
  /** "Settings > Credits" (the "More fields" link): the fields this dialog does not ask for, detected but waiting there. */
  onMoreFields: () => void;
  notify: Notify;
}) {
  const api = useApi();
  // Without the app's holder (a dialog on its own) the text lasts as long as the dialog.
  const shared = useContext(SetupSavesContext);
  const own = useMemo(() => createSetupSaves({ toast: () => {}, release: () => {} }, () => false), []);
  const saves = shared ?? own;
  const overlay = useOverlay();
  const [kept] = useState(() => saves.draft(state.documentId));
  const [values, setValues] = useState<Partial<Record<keyof CreditValues, string>>>(
    () => kept?.values ?? Object.fromEntries(state.fields.map((field) => [field.field, field.candidate?.value ?? ''])),
  );
  // Offered only while the global default is empty (the only reason Narrator is ever among `fields`),
  // not ticked beforehand, so a first answer is this project's only (council on #4529).
  const [useForAllProjects, setUseForAllProjects] = useState(kept?.useForAll ?? false);
  const [busy, setBusy] = useState(false);
  // A Save is out: the dialog may be left, and "Don't ask" waits for it.
  const [sending, setSending] = useState(false);
  useEffect(() => saves.keep(state.documentId, values, useForAllProjects), [saves, state.documentId, values, useForAllProjects]);
  const askedTokens = new Set(state.fields.map((field) => field.token));
  const moreFields = state.candidates.filter((candidate) => !askedTokens.has(candidate.token));

  // A call the host has not answered at the limit: the dialog is given back with what was typed, and a second press sends nothing while the first is still out (#3461 round 11 BR-D).
  // An answer that lands after the limit finishes the setup only while the dialog holds what the save sent: text typed since stays, with the dialog (#3461 round 12 BR-E1).
  const outstanding = useRef(false);
  const lateAnswer = useRef(false);
  const mounted = useRef(true);
  const valuesNow = useRef(values);
  valuesNow.current = values;
  // What the save that is out was sent with: while the fields still hold it, leaving loses nothing.
  const sent = useRef('');
  // The "Discard what you typed?" question is up.
  const asking = useRef(false);
  // An answer that lands after the limit finishes the setup only while the fields hold what was sent.
  const follow = (call: Promise<CreditsSetupState>) => {
    const settled = () => {
      outstanding.current = false;
      setSending(false);
    };
    return call.then(
      (next) => {
        settled();
        // The save did finish: what was said about it not finishing is no longer true.
        if (lateAnswer.current) overlay.dismissTopic(SETUP_SAVE_TOPIC);
        if (!lateAnswer.current || !mounted.current || JSON.stringify(valuesNow.current) !== sent.current) return;
        onDone(next);
      },
      (error: unknown) => {
        settled();
        // Refused after the limit, under the open dialog: the reason takes the place of "did not finish".
        if (lateAnswer.current && mounted.current) notify(apiErrorMessage(error), 'error', undefined, undefined, undefined, SETUP_SAVE_TOPIC);
      },
    );
  };
  // A save already past its limit when the dialog opens: the fields are free at once, with the save still out.
  const waitOn = (out: Promise<CreditsSetupState>) => {
    outstanding.current = true;
    lateAnswer.current = true;
    sent.current = JSON.stringify(valuesNow.current);
    setSending(true);
    void follow(out);
  };
  const run = async (action: () => Promise<CreditsSetupState>, save = false) => {
    if (outstanding.current) {
      notify('Your first save is still waiting for an answer.', 'info', undefined, undefined, undefined, SETUP_SAVE_TOPIC);
      return;
    }
    setBusy(true);
    setSending(save);
    outstanding.current = true;
    sent.current = JSON.stringify(valuesNow.current);
    const call = action();
    void follow(call);
    lateAnswer.current = false;
    try {
      const next = await withinSaveLimit(call);
      if (mounted.current) onDone(next);
    } catch (error) {
      // A dialog that has been left says nothing: a failed save is the held notice's (`setupSaves`).
      if (!mounted.current) return;
      if (error instanceof SaveTimeout) {
        lateAnswer.current = true;
        notify(SAVE_UNFINISHED, 'error', undefined, undefined, undefined, SETUP_SAVE_TOPIC);
      } else notify(apiErrorMessage(error), 'error', undefined, undefined, undefined, SETUP_SAVE_TOPIC);
    } finally {
      setBusy(false);
    }
  };
  // Set again on every mount: StrictMode runs the cleanup and mounts the same instance once more. A dialog reopened while its save
  // is still out waits for that save.
  const joined = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const detach = saves.attach(state.documentId);
    const draft = saves.draft(state.documentId);
    const out = draft?.out;
    if (out && !joined.current) {
      joined.current = true;
      if (draft.unanswered) waitOn(out);
      else void run(() => out, true);
    }
    return () => {
      mounted.current = false;
      detach();
      // What was said about its save goes with it. Waits a tick, as a remount (StrictMode) is not a close.
      setTimeout(() => !mounted.current && overlay.dismissTopic(SETUP_SAVE_TOPIC));
    };
    // Once per dialog: `run` is the first render's, and reads only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The host writes the narrator name to the Narrator name setting, for all projects or this one (CreditsSetupSave).
  const save = () => {
    overlay.dismissTopic(SETUP_SAVE_TOPIC);
    return run(() => saves.send(state.documentId, values, useForAllProjects, api.creditsSetupSave(values, useForAllProjects)), true);
  };
  // Values the narrator changed from what was filled in: Escape, the close button, Not now and Don't ask would drop them, so each asks first. Save is the way to keep them (#3400).
  const typed = state.fields.some((field) => (values[field.field] ?? '') !== (field.candidate?.value ?? ''));
  const leaving = (action: () => Promise<CreditsSetupState>, waitsForSave: boolean) => async () => {
    // A second Escape while the question is up (two in one tick) would answer it for two calls (#4497).
    if (asking.current || (busy && !sending)) return;
    const unsent = () => !outstanding.current || JSON.stringify(valuesNow.current) !== sent.current;
    if (typed && unsent()) {
      asking.current = true;
      const discard = await confirmDiscard('what you typed');
      asking.current = false;
      if (!discard) return;
      // With a save still out, what it sent is kept: only the typing since is discarded.
      if (outstanding.current) saves.keep(state.documentId, JSON.parse(sent.current) as SetupValues, useForAllProjects);
      else saves.drop(state.documentId);
    }
    // A save is out: the dialog goes at once and the save carries on (#4497). "Don't ask" waits for it.
    if (outstanding.current && !waitsForSave) {
      // So the page does not open the dialog again by itself. Nothing waits for this answer.
      void api.creditsSetupDismiss('session').catch(() => {});
      mounted.current = false;
      onDone({ ...state, needed: false });
      return;
    }
    await run(action);
  };
  const notNow = leaving(() => api.creditsSetupDismiss('session'), false);
  const dontAsk = leaving(() => api.creditsSetupDismiss('project'), true);

  const fieldCount = state.fields.length;

  return (
    <Dialog
      dismissOnOutsidePress={false}
      title="Set up the credits"
      description={`Your opening and closing credits need ${plural(fieldCount, 'value')}. We filled in what the manuscript already says; check them and save.`}
      onClose={() => void notNow()}
      actions={
        <>
          <Button variant="secondary" type="button" disabled={busy || sending} onClick={() => void dontAsk()}>
            Don&rsquo;t ask for this project
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" type="button" disabled={busy && !sending} onClick={() => void notNow()}>
              Not now
            </Button>
            <Button variant="primary" type="button" disabled={busy} pending={busy} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-3">
        {state.fields.map((field, index) => (
          <div key={field.field}>
            <Field
              label={field.token}
              value={values[field.field] ?? ''}
              readOnly={busy}
              onEnter={() => {
                if (!busy) void save();
              }}
              autoFocus={index === 0}
              onChange={(value) => setValues((current) => ({ ...current, [field.field]: value }))}
            />
            {field.candidate ? (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                {candidateCaption(field.candidate)}
              </p>
            ) : field.field === 'narrator' && !(values.narrator ?? '').trim() ? (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Not set yet: nothing in the manuscript names the narrator.
              </p>
            ) : null}
            {/* The option sits a step below the hint it follows, not against it (XPR1-30). */}
            {field.field === 'narrator' && (
              <div className="mt-2">
                <Checkbox checked={useForAllProjects} disabled={busy} onChange={setUseForAllProjects}>
                  Use for all my projects (saved as your default in Settings &gt; Project)
                </Checkbox>
              </div>
            )}
          </div>
        ))}
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Only empty values are filled in; nothing you have already set is changed.
          {moreFields.length > 0 && (
            <>
              {' '}
              {humanList(moreFields.map((candidate) => CANDIDATE_LABELS[candidate.token] ?? candidate.token))} {moreFields.length === 1 ? 'was' : 'were'} also
              found and {moreFields.length === 1 ? 'is' : 'are'} waiting in{' '}
              <Button variant="link" onClick={onMoreFields}>
                Settings &gt; Credits
              </Button>
              .
            </>
          )}
        </p>
      </div>
    </Dialog>
  );
}
