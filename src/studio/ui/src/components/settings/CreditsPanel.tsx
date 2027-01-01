import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useReadAgain } from '../layout/useReadAgain';
import { isolatedIfRtl } from '../../visibleText';
import { apiErrorMessage } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import { previewParts } from '../../creditsPreviewParts';
import type { CreditsRenderResult, CreditTemplate, CreditValues, DetectedCandidate } from '../../types';
import { hostTrim } from '../../studio/hostTrim';
import { useGuardedAction, useSharedSave, useUnsavedDraft, withinSaveLimit, SaveTimeout } from '../../studio/drafts/unsavedDrafts';
import { projectDataChanged } from './data/projectDataSignal';
import { CREDITS_FIELDS, CREDITS_HEADING, CREDITS_SECTION } from './creditsLayout';
import { RetailSamplePanel } from './RetailSamplePanel';
import { UnreadLine } from '../layout/UnreadLine';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { Field, FIELD_LABEL_CLASSES } from '../primitives/Field';
import { Select } from '../primitives/Select';
import { Highlight } from '../primitives/Highlight';
import { StatusBadge } from '../primitives/StatusBadge';
import type { Notify } from '../primitives/Toast';
import { forgetSaveReports, saveOrAsk } from '../layout/saveOrAsk';
import { plural, pluralWord, formatCount } from '../../plural';
import { useQuietWindow } from '../../quietWindow';
import { overlay } from '../../overlay/overlayService';
import { useSameQuestion } from '../../hooks/useSameQuestion';

/** Why the values and their suggestions are held while a clear is out: it empties whatever is in them when it ends. */
const STILL_CLEARING = 'The credits are still being cleared. The values can be changed when it ends.';

/** How long the typing of a project value rests before a failed save is tried again or asked about: a dialog over the typing would take the letters. */
const ASK_AFTER_QUIET_MS = 1500;

const KIND_LABEL: Record<string, string> = { opening: 'Opening', closing: 'Closing', chapter_announcement: 'Chapter announcement' };

/** The picker's label: the name with its kind, unless the name already says it ("ACX minimum (opening)") or is the kind. */
function templateLabel(template: { name: string; kind: string }): string {
  const kind = KIND_LABEL[template.kind] ?? template.kind;
  const name = template.name.toLowerCase();
  // A name that is the kind ("Chapter announcement") or already says it is not followed by the kind again (alignment audit R3SE2-6).
  return name === kind.toLowerCase() || name.includes(`(${kind.toLowerCase()})`) ? template.name : `${template.name} (${kind})`;
}
const NEW_TEMPLATE_NAME = 'New template';
const KIND_OPTIONS = [
  { value: 'opening', label: 'Opening' },
  { value: 'closing', label: 'Closing' },
  { value: 'chapter_announcement', label: 'Chapter announcement' },
];
const BODY_HINT: Record<string, string> = {
  chapter_announcement:
    'Read at the head of every chapter. [Chapter] is the chapter heading and [Chapter Title] its subtitle; wrap a part in { } to drop it when a token in it is empty, as in [Chapter]{: [Chapter Title]}.',
};
const DEFAULT_BODY_HINT =
  'Bracketed tokens such as [Title], [Author] and [Narrator] are filled from the project values below. Wrap a part in { } to drop it when a token in it is empty.';

/** The project's own credit token value fields: every one is optional and per-project. The narrator name is not one: it is the Narrator name row. */
const VALUE_FIELDS: { key: keyof CreditValues; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'subtitle', label: 'Subtitle' },
  { key: 'author', label: 'Author' },
  { key: 'series', label: 'Series' },
  { key: 'bookNumber', label: 'Book number' },
  { key: 'copyright', label: 'Copyright' },
  { key: 'year', label: 'Year' },
  { key: 'copyrightHolder', label: 'Copyright holder' },
  { key: 'publisher', label: 'Publisher' },
];

// A DetectedCandidate's token is a credits.Values Go field name ("Title", "CopyrightHolder"), not this panel's
// lowerCamelCase key; every VALUE_FIELDS key maps to its token by capitalizing the first letter, with no
// exceptions to keep track of as fields are added.
/** What Clear credits removes, named in its confirmation: every project value field. */
const CLEARED_FIELDS = `${VALUE_FIELDS.slice(0, -1)
  .map(({ label }) => label)
  .join(', ')} and ${VALUE_FIELDS[VALUE_FIELDS.length - 1]!.label}`;

/** The narrator name the credits use (`''` when none), and whether it is this project's own rather than the all-projects one. */
export type NarratorInUse = { name: string; own: boolean };

const detectedToken = (key: keyof CreditValues): string => key.charAt(0).toUpperCase() + key.slice(1);

// previewParts (splitting an unresolved token out as its own chip marker) lives in ../../creditsPreviewParts,
// shared with the Manuscript pseudo-entries so both surfaces highlight an unresolved token the same way.

/**
 * Settings > Credits: the narrator's template library (shipped defaults
 * plus their own, add/duplicate/edit/delete), this project's own credit values with suggestions seeded from the
 * manuscript, and a live preview rendered by the same Go renderer the estimate and the teleprompter use.
 * Saving values never blocks on an unresolved token; this panel only shows the count and chip. Clear credits empties every project
 * value at once, after a confirmation; the template library stays.
 */
export function CreditsPanel({ notify, narrator, onChangeNarrator }: { notify: Notify; narrator?: NarratorInUse; onChangeNarrator: () => void }) {
  const api = useApi();
  const [templates, setTemplates] = useState<CreditTemplate[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [draftName, setDraftName] = useState('');
  const [draftKind, setDraftKind] = useState('opening');
  const [draftBody, setDraftBody] = useState('');
  const [templateDirty, setTemplateDirty] = useState(false);
  const [values, setValues] = useState<CreditValues>({});
  // The value fields wait for the first read of the project's values: a value typed before it lands would be saved with every other value empty, and the host replaces all ten (#3461 round 13 BR-F).
  const [valuesLoaded, setValuesLoaded] = useState(false);
  // The first template list: the editor and the picker wait for it, since a list that lands later resets the editor to the first template and would drop what was typed (#3461 round 14 BR-I).
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [valuesFailed, setValuesFailed] = useState(false);
  const [valuesWhy, setValuesWhy] = useState('');
  const [detected, setDetected] = useState<DetectedCandidate[]>([]);
  const [preview, setPreview] = useState<CreditsRenderResult>();
  // A chapter announcement previews for the first narration chapter: which one, out of how many, and why there
  // is nothing to show when the project has no manuscript yet.
  const [previewScope, setPreviewScope] = useState<{ chapter: string; count: number }>();
  const [previewProblem, setPreviewProblem] = useState('');
  const [templatesFailed, setTemplatesFailed] = useState(false);
  const [templatesWhy, setTemplatesWhy] = useState('');
  // Guards a second click while a template action is in flight: every button below that starts one disables until it ends.
  const [busy, setBusy] = useState(false);
  // A Duplicate or a Delete is out: the editor is about to move onto another template, so what is typed now would be lost, and it is off until the list lands (#3461 round 15 BR-L).
  const [switching, setSwitching] = useState(false);
  const [savingValues, setSavingValues] = useState(false);
  // The values as typed, ahead of the last render, and the one save of them that may be out: the fields stay on while it runs, and it sends what was typed meanwhile when it ends (#3522).
  const latestValues = useRef<CreditValues>({});
  const valuesSave = useRef<Promise<void> | null>(null);
  // What the host last accepted or read out, and what is on its way there. Typed values that are neither are held like any unsaved draft.
  const savedValues = useRef(latestValues.current);
  const sendingValues = useRef<CreditValues>(null);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const showValues = useCallback((next: CreditValues) => {
    latestValues.current = next;
    setValues(next);
  }, []);
  const [confirmingClear, setConfirmingClear] = useState(false);
  // Delete asks first: a deleted template, a shipped one too, cannot be brought back (#4502).
  const [confirmingDelete, setConfirmingDelete] = useState<CreditTemplate>();
  // New puts focus in the Name field; a count, so pressing New again moves it there again.
  const [newAsked, setNewAsked] = useState(0);
  const editor = useRef<HTMLDivElement>(null);
  const valueFields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (newAsked > 0) editor.current?.querySelector('input')?.select();
    if (newAsked > 0) editor.current?.querySelector('input')?.focus();
  }, [newAsked]);
  const [clearing, setClearing] = useState(false);

  const guarded = useGuardedAction();
  const selected = templates.find((template) => template.id === selectedId);
  const templatesNow = useRef(templates);
  templatesNow.current = templates;
  // What the editor holds and which template it is on, as of the last render, for a save that resolves long after it started.
  const editorNow = useRef({ id: selectedId, name: draftName, kind: draftKind, body: draftBody });
  const templateDirtyNow = useRef(false);
  templateDirtyNow.current = templateDirty;
  editorNow.current = { id: selectedId, name: draftName, kind: draftKind, body: draftBody };
  // The template the editor was last reset from. A list read again for the same template (after a save, a duplicate) resets the editor only when nothing was typed since:
  // text typed on it while a save was in flight stays, as an edit still to save, and text typed on another template is never put back on this one (#3461).
  const baseline = useRef<{ id: string; name: string; kind: string; body: string } | null>(null);
  /** What the last save sent, for Save & continue to see that more was typed while it ran. */
  // Which New template the editor is on (a number that grows with each New), and which of them had a save that went past the limit with no answer. An answer that lands late is
  // that draft's: it takes over the editor only while the editor is still on it, and a second Save of the same draft waits for it instead of creating a second template (#3461 B1, B2).
  const draftSeq = useRef(0);
  const pendingCreates = useRef(new Set<number>());
  // The id a New draft's late-answered save created, for as long as the draft lives: its next Save writes to that template and never creates another, even when the list read that
  // should have shown it failed (#3461 round 9 C-2).
  const createdIds = useRef(new Map<number, string>());
  const lastSent = useRef<{ id: string; name: string; kind: string; body: string } | null>(null);

  // Every read of the template list (the load, the list alone, a Retry) takes a number, and only the latest one is drawn: an older answer that lands after a newer read has
  // committed (a Duplicate, a Save, a Delete) would put its stale list back, drop a copy the narrator is typing on, revert a saved body or bring a deleted template back (#3461
  // round 11 BR-A, BR-B, BR-C). The project values have their own number, since only a load reads them.
  const listSeq = useRef(0);
  const valuesSeq = useRef(0);
  // The project values alone, bounded by the save limit: a read that fails or never answers says so with a Retry that reads them again, and the fields stay off until they land, since a
  // value typed over values that were never read would be saved with every other value empty (#3461 round 14 BR-F2).
  const readValues = useCallback(async () => {
    const mine = ++valuesSeq.current;
    try {
      // A read sent before a save has landed could answer with the old values.
      await valuesSave.current;
      const projectValues = await withinSaveLimit(api.creditsProjectValues());
      if (mine !== valuesSeq.current) return;
      // Values the host has not taken (a failed save) stay in the fields, for Retry to send.
      if (latestValues.current === savedValues.current) {
        savedValues.current = projectValues.values;
        showValues(projectValues.values);
      }
      setValuesLoaded(true);
      setValuesFailed(false);
      setDetected(projectValues.detected);
    } catch (error) {
      if (mine !== valuesSeq.current || !mounted.current) return;
      setValuesFailed(true);
      setValuesWhy(error instanceof SaveTimeout ? 'the host did not answer' : apiErrorMessage(error));
    }
  }, [api, showValues]);
  // The template list alone, bounded by the save limit: a Retry or a late answer's read only refreshes the list and never moves the editor (`load` would put a New draft onto the first
  // template and drop what was typed in it) (#3461 round 10 C-3, C-5). The first read, or one that `reselect` asks for (after a Duplicate or a Delete), also puts the editor on a template
  // that is in the list. A read that fails or never answers says so with a Retry, and the editor stays off until a read lands (#3461 round 15 BR-K1).
  const templatesLoadedRef = useRef(false);
  templatesLoadedRef.current = templatesLoaded;
  const readTemplates = useCallback(
    async (reselect = false): Promise<boolean> => {
      const mine = ++listSeq.current;
      try {
        const read = await withinSaveLimit(api.creditsTemplates());
        if (mine !== listSeq.current) return true;
        setTemplates(read);
        if (reselect || !templatesLoadedRef.current) {
          setSelectedId((current) => (read.some((template) => template.id === current) ? current : (read[0]?.id ?? '')));
        }
        setTemplatesLoaded(true);
        setTemplatesFailed(false);
        return true;
      } catch (error) {
        // A read that was overtaken says nothing: the newer one decides what the narrator sees.
        if (mine !== listSeq.current || !mounted.current) return false;
        setTemplatesFailed(true);
        setTemplatesWhy(error instanceof SaveTimeout ? 'the host did not answer' : apiErrorMessage(error));
        return false;
      }
    },
    [api],
  );
  // The list and the values are read apart: the list is what a Duplicate or a Delete waits for, and the values read (up to the save limit) must not keep the editor off meanwhile.
  const load = useCallback(async (): Promise<boolean> => {
    void readValues();
    return readTemplates(true);
  }, [readValues, readTemplates]);
  useEffect(() => {
    void load();
  }, [load]);
  useReadAgain(templatesFailed, () => readTemplates(!templatesLoadedRef.current), { name: 'the templates', why: templatesWhy });
  useReadAgain(valuesFailed, readValues, { name: 'this project’s values', why: valuesWhy });

  useEffect(() => {
    if (!selected) {
      baseline.current = null;
      // The template the editor was on is no longer in the list (a list that landed without it) while text is typed in the editor: the text stays, as a New draft, and is never blanked
      // with no question (#3461 round 16 BR-M).
      const typed = editorNow.current;
      if (typed.id !== '' && hostTrim(typed.body) !== '' && templateDirtyNow.current) {
        draftSeq.current += 1;
        setSelectedId('');
        return;
      }
      setDraftName('');
      setDraftKind('opening');
      setDraftBody('');
      setTemplateDirty(false);
      return;
    }
    const before = baseline.current;
    const typed = editorNow.current;
    baseline.current = { id: selected.id, name: selected.name, kind: selected.kind, body: selected.body };
    if (lastSent.current && lastSent.current.id !== selected.id) lastSent.current = null;
    if (before && before.id === selected.id && (typed.name !== before.name || typed.kind !== before.kind || typed.body !== before.body)) {
      // Against what the last save wrote, which a list read that is late or failed has not brought into `selected`: an edit the automatic second save wrote is clean (#3461 F).
      const saved = lastSent.current?.id === selected.id ? lastSent.current : selected;
      setTemplateDirty(typed.name !== saved.name || typed.kind !== saved.kind || typed.body !== saved.body);
      return;
    }
    setDraftName(selected.name);
    setDraftKind(selected.kind);
    setDraftBody(selected.body);
    setTemplateDirty(false);
  }, [selected]);

  useEffect(() => {
    let active = true;
    const show = (result: CreditsRenderResult | undefined, scope?: { chapter: string; count: number }, problem = '') => {
      if (!active) return;
      setPreview(result);
      setPreviewScope(scope);
      setPreviewProblem(problem);
    };
    if (draftKind === 'chapter_announcement') {
      api
        .creditsChapterAnnouncements(draftBody)
        .then((announcements) =>
          announcements[0] ? show(announcements[0].result, { chapter: announcements[0].chapter, count: announcements.length }) : show(undefined),
        )
        .catch((error) => show(undefined, undefined, apiErrorMessage(error)));
    } else {
      api
        .creditsPreview(draftBody)
        .then((result) => show(result))
        .catch(() => show(undefined));
    }
    return () => {
      active = false;
    };
    // The host renders from what it has saved, so the preview is asked again when a send ends (`savingValues`).
  }, [api, draftBody, draftKind, values, savingValues, narrator?.name]);

  // The template the host just answered with goes into the list at once: the read that follows can fail, and the picker and the editor must not stay on the text from before (#3488).
  const keepTemplate = (template: CreditTemplate) =>
    setTemplates((list) =>
      list.some((item) => item.id === template.id) ? list.map((item) => (item.id === template.id ? template : item)) : [...list, template],
    );

  const whyNotSaved = useRef<string>(undefined);
  const timedOut = useRef(false);
  const askedByQuestion = useRef(false);
  const saveTemplateNow = async (): Promise<boolean> => {
    whyNotSaved.current = undefined;
    const { body, name } = editorNow.current;
    if (hostTrim(body) === '' || (name !== '' && hostTrim(name) === '')) return false;
    const seq = draftSeq.current;
    if (!selected && pendingCreates.current.has(seq)) {
      notify('Your first save of this template is still waiting for an answer. The template appears in the list when it lands.');
      return false;
    }
    setBusy(true);
    const sent = { id: selectedId, name: draftName, kind: draftKind, body: draftBody };
    try {
      // A save the host never answers gives the editor back at the limit: the picker and the buttons are free again and the text is still here (#3461 G).
      const creating = !selected && !createdIds.current.has(seq);
      const call = api.saveCreditsTemplate(selected?.id ?? createdIds.current.get(seq) ?? '', draftKind, draftName, draftBody);
      // A New template whose save answers after the limit has no id yet: when the answer lands and the editor is still on that draft it takes the id, so Save again does not
      // create a second template (#3461 G2).
      // Whether the host answered at all, even with a refusal: only a call still out at the limit can land later and create a template.
      let answered = false;
      void call.then(
        () => void (answered = true),
        () => void (answered = true),
      );
      if (creating)
        void call
          .then(async (late) => {
            if (!pendingCreates.current.has(seq)) return;
            createdIds.current.set(seq, late.id);
            // The list is read first, and only then is it decided whether the editor is still on the draft that started this save: the narrator can pick another template, Discard or press New
            // while the read is out, and the editor and its text must stay where they went, the list only learning the template that was created (#3461 round 7 BR1). The read is the
            // templates alone, since `load` would also move a New draft onto the first template.
            // The draft stays marked as having a save out until the read ends, so a Save pressed meanwhile (the editor's or Save & continue's) creates nothing (#3461 round 9 C-1).
            await readTemplates();
            pendingCreates.current.delete(seq);
            if (draftSeq.current !== seq || editorNow.current.id !== '') return;
            // The editor moves onto the template that was created, with what is in it now: text typed after the limit is an edit of that template still to save, not something
            // the template's own body replaces (#3461 round 7 N1). The baseline and what was last sent say what the template holds.
            baseline.current = { id: late.id, name: sent.name, kind: sent.kind, body: sent.body };
            lastSent.current = { id: late.id, name: sent.name, kind: sent.kind, body: sent.body };
            setSelectedId(late.id);
          })
          .catch(() => pendingCreates.current.delete(seq));
      const saved = await withinSaveLimit(call).catch((error) => {
        if (creating && !answered) pendingCreates.current.add(seq);
        throw error;
      });
      pendingCreates.current.delete(seq);
      // The template exists now: whatever the list read after this shows, the next Save of this draft writes to it and creates no second one (#3461 round 10 C-4).
      if (creating) createdIds.current.set(seq, saved.id);
      forgetSaveReports(overlay, ['credit-template']);
      notify('Credit template saved.');
      // The narrator may have gone to another template while this ran (Discard & continue): then the save is done and the editor stays where they went, with what they
      // typed there. Text typed on this template since the save started is not in what was saved: it stays in the editor as an edit still to save, and Save template or Save & continue then sends it in a second save of its own (a second \"saved\" notice) (#3461).
      const typed = editorNow.current;
      const stillHere = typed.id === sent.id;
      const typedSince = stillHere && (typed.name !== sent.name || typed.kind !== sent.kind || typed.body !== sent.body);
      lastSent.current = { ...sent, id: saved.id };
      if (stillHere) {
        setTemplateDirty(typedSince);
        // A New template moves onto what was sent, so text typed while it saved is kept as an edit of it.
        if (sent.id === '') baseline.current = { ...sent, id: saved.id };
        setSelectedId(saved.id);
      }
      keepTemplate(saved);
      projectDataChanged();
      await load();
      return true;
    } catch (error) {
      whyNotSaved.current = apiErrorMessage(error);
      timedOut.current = error instanceof SaveTimeout;
      return false;
    } finally {
      setBusy(false);
    }
  };
  // The editor's Save and the question's Save & continue share one request: pressing both sends one (#3404).
  const saveOnce = useSharedSave(saveTemplateNow);
  // Save & continue while a save is on its way joins it, and then saves what was typed after it started, so the move never goes on with that text left behind (#3461).
  const saveAllTyped = async (): Promise<boolean> => {
    const saved = await saveOnce();
    const sent = lastSent.current;
    const typed = editorNow.current;
    // A body cleared while the first save ran is not sent by the second: the edit stays held as "still needs some text" (#3461 round 14 BR-H).
    if (
      saved &&
      sent &&
      sent.id !== '' &&
      typed.id === sent.id &&
      hostTrim(typed.body) !== '' &&
      (typed.name === '' || hostTrim(typed.name) !== '') &&
      (typed.name !== sent.name || typed.kind !== sent.kind || typed.body !== sent.body)
    )
      return saveOnce();
    return saved;
  };
  // A save that failed is tried again and then asked about (#5046). The leave question says why itself, so its save asks nothing of its own (#4634).
  const saveTemplate = async (): Promise<boolean> => {
    if (askedByQuestion.current) return saveAllTyped();
    const seq = draftSeq.current;
    const { id } = editorNow.current;
    let saved = false;
    await saveOrAsk(overlay, {
      of: 'credit-template',
      failed: 'The template was not saved',
      // A second send of a New template could create a second one.
      repeatable: id !== '',
      // Only while the editor is still on what failed: a save sends what the editor holds, which would otherwise be another template's half-typed text (#4502).
      wanted: () => mounted.current && draftSeq.current === seq && (editorNow.current.id === id || editorNow.current.id === createdIds.current.get(seq)),
      save: async () => {
        saved = await saveAllTyped();
        if (!saved && whyNotSaved.current !== undefined) throw new (timedOut.current ? SaveTimeout : Error)(whyNotSaved.current);
      },
    });
    return saved;
  };
  // The template editor holds a draft that waits for Save template (the project values below save as they are typed), so leaving the page asks (#3400).
  // A New template with nothing typed, or an edit put back as it was, holds nothing.
  const savedText = selected && lastSent.current?.id === selected.id ? lastSent.current : selected;
  const draftHeld =
    templateDirty &&
    (savedText
      ? draftName !== savedText.name || draftKind !== savedText.kind || draftBody !== savedText.body
      : draftBody !== '' || (draftName !== NEW_TEMPLATE_NAME && draftName !== ''));
  // A template with no text would replace a built-in with an empty one (and blank the credits that use it), and a name of spaces only cannot be told apart in the picker: neither can be saved, and the question offers only to keep
  // editing or discard (#3461 narrator smoke, finding 1; main saved it silently).
  const blankTemplate = hostTrim(draftBody) === '';
  // Spaces only. An empty name is fine: the host names the template by its kind, and New starts that way.
  const blankName = draftName !== '' && hostTrim(draftName) === '';
  // Why Save template is off, on the button itself: a line under a field would move everything below it.
  // A button off with a reason keeps the focus that pressed it, so a second Enter does nothing rather than landing in the text (#4502).
  const saveBlocked =
    !templatesLoaded || busy
      ? ''
      : !templateDirty
        ? 'No changes to save.'
        : blankName
          ? 'Give the template a name.'
          : blankTemplate
            ? 'Type the template’s text.'
            : '';
  useUnsavedDraft('credits-template', {
    dirty: draftHeld,
    label: 'your credit template edit',
    ...(blankTemplate
      ? { needs: 'some text' }
      : blankName
        ? { needs: 'a name' }
        : {
            // The leave question says why itself (#4634), so this save says nothing of its own when it fails.
            save: async () => {
              askedByQuestion.current = true;
              try {
                return await saveTemplate();
              } finally {
                askedByQuestion.current = false;
              }
            },
          }),
    whyNot: () => whyNotSaved.current,
    discard: () => {
      forgetSaveReports(overlay, ['credit-template']);
      setTemplateDirty(false);
    },
  });
  const newTemplate = () => {
    draftSeq.current += 1;
    setSelectedId('');
    setDraftName(NEW_TEMPLATE_NAME);
    setDraftKind('opening');
    setDraftBody('');
    setTemplateDirty(true);
    setNewAsked((count) => count + 1);
  };
  // A Duplicate or a Delete moves the editor onto another template under the same two buttons, so the second click of a double click would act on that one too.
  const moved = useQuietWindow();
  // By id, so a Retry acts on the template that failed.
  const duplicateTemplate = async (id: string) => {
    moved.start();
    setBusy(true);
    setSwitching(true);
    try {
      let copy: CreditTemplate | undefined;
      await saveOrAsk(overlay, {
        of: `credit-duplicate:${id}`,
        failed: 'The template was not duplicated',
        repeatable: false,
        wanted: () => mounted.current,
        save: async () => {
          copy = await api.duplicateCreditsTemplate(id);
        },
      });
      if (!copy) return;
      const duplicate = copy;
      // The Name field shows this name left to right (an input with no direction of its own), so the toast does too: first-strong would turn a name that starts with a right-to-left letter round and put the added "copy" on the other side (#4129).
      notify(`Duplicated as "${isolatedIfRtl(duplicate.name, 'ltr')}".`);
      projectDataChanged();
      keepTemplate(duplicate);
      setSelectedId(duplicate.id);
      await load();
    } finally {
      setBusy(false);
      setSwitching(false);
    }
  };
  const deleteTemplate = async (gone: string) => {
    moved.start();
    setBusy(true);
    setSwitching(true);
    try {
      const deleted = await saveOrAsk(overlay, {
        of: `credit-delete:${gone}`,
        failed: 'The template was not deleted',
        // A second send after one that did land would fail with "no such template".
        repeatable: false,
        wanted: () => mounted.current,
        save: () => api.deleteCreditsTemplate(gone),
      });
      if (!deleted) return;
      notify('Credit template deleted.');
      // Deleting the template takes the text typed for it along: the button is the narrator's answer, so it does not ask to save a template about to go (#3404).
      // The editor leaves the deleted template at once, onto the next one that is left, and not only when the list read after it lands: that read can fail or time out, and until then a Save
      // would send the id of a template that is gone and the text typed on it would be blanked by the list that finally lands (#3461 round 16 BR-M). An editor that is on
      // another template by now (a Retry) stays there with what is typed in it.
      if (editorNow.current.id === gone) {
        setTemplateDirty(false);
        setSelectedId(templatesNow.current.find((template) => template.id !== gone)?.id ?? '');
      }
      setTemplates((list) => list.filter((template) => template.id !== gone));
      projectDataChanged();
      // Not `load`: its read moves a New draft onto the first template.
      void readValues();
      await readTemplates();
    } finally {
      setBusy(false);
      setSwitching(false);
    }
  };

  // Sends the latest values, and again for as long as more was typed while a send was out, so there is one save at a time (short of one that passed the limit).
  const whyValuesNotSaved = useRef<string>(undefined);
  // A save of the values failed and none has worked since: what is typed counts as unsaved even while another try is out.
  const valuesRefused = useRef(false);
  const typedAt = useRef(0);
  const leavingValues = useRef(false);
  /** Ends the wait below at once: focus left the values, the leave question was answered with Save, or the panel went. */
  const endWait = useRef<() => void>(undefined);
  useEffect(() => () => endWait.current?.(), []);
  const typingRested = () =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        clearTimeout(timer);
        endWait.current = undefined;
        resolve();
      };
      const check = () => {
        const left = typedAt.current + ASK_AFTER_QUIET_MS - Date.now();
        if (left <= 0) done();
        else timer = setTimeout(check, left);
      };
      endWait.current = done;
      check();
    });
  const sendValues = (byQuestion = false) => {
    // Not after the panel is gone: the project may have changed under it.
    if (valuesSave.current || !mounted.current) return;
    // A read already out was answered before this write: it is out of date, whichever button sent the write.
    valuesSeq.current += 1;
    setSavingValues(true);
    whyValuesNotSaved.current = undefined;
    // Sends what the fields hold by then, never an older copy.
    const send = async () => {
      try {
        let sent: CreditValues;
        do {
          sent = latestValues.current;
          sendingValues.current = sent;
          redraw();
          await withinSaveLimit(api.saveCreditsProjectValues(sent));
          savedValues.current = sent;
          valuesRefused.current = false;
          forgetSaveReports(overlay, ['credit-values']);
          projectDataChanged();
        } while (latestValues.current !== sent);
      } catch (error) {
        valuesRefused.current = true;
        sendingValues.current = null;
        redraw();
        throw error instanceof SaveTimeout ? new SaveTimeout('the host did not answer') : error;
      }
    };
    valuesSave.current = (async () => {
      try {
        // The leave question says why itself, so its send asks nothing of its own.
        if (byQuestion) await send();
        else
          await saveOrAsk(overlay, {
            of: 'credit-values',
            failed: 'The project values were not saved',
            wanted: () => mounted.current,
            // A failure waits until the typing rests, and the next try sends what the fields hold by then.
            save: async () => {
              try {
                await send();
              } catch (error) {
                if (mounted.current) await typingRested();
                // The leave question's Save sends them itself and says why itself.
                if (!leavingValues.current) throw error;
                return false;
              }
            },
          });
      } catch (error) {
        whyValuesNotSaved.current = apiErrorMessage(error);
      } finally {
        valuesSave.current = null;
        sendingValues.current = null;
        setSavingValues(false);
        redraw();
      }
    })();
  };
  const saveValue = (key: keyof CreditValues, value: string) => {
    if (!valuesLoaded) return;
    // A read of the values that was started before this edit would put the old value back when it lands: it is out of date from here (#3461 round 12 BR-E2).
    valuesSeq.current += 1;
    typedAt.current = Date.now();
    showValues({ ...latestValues.current, [key]: value });
    sendValues();
  };
  // Leaving (or switching project) with typed values not yet sent asks first: nothing is sent after the panel is gone, which could be to another project.
  useUnsavedDraft('credits-values', {
    // The refs, not `values`: before the first read its empty object is another one, and nothing is typed yet.
    dirty: latestValues.current !== savedValues.current && (valuesRefused.current || latestValues.current !== sendingValues.current),
    label: "this project's credit values",
    save: async () => {
      leavingValues.current = true;
      endWait.current?.();
      await valuesSave.current;
      sendValues(true);
      await valuesSave.current;
      leavingValues.current = false;
      return latestValues.current === savedValues.current;
    },
    whyNot: () => whyValuesNotSaved.current,
    discard: () => {
      forgetSaveReports(overlay, ['credit-values']);
      showValues((valuesRefused.current ? null : sendingValues.current) ?? savedValues.current);
    },
  });
  // Clear credits: every one of this project's values goes back to empty in one save, so the credits ask for them again. The template
  // library is the narrator's across projects and stays; a template is removed with Delete above.
  const sameClear = useSameQuestion(confirmingClear);
  const clearValues = async () => {
    // As `sendValues`: nothing is cleared after the panel is gone, which could be in another project.
    if (!mounted.current) return;
    valuesSeq.current += 1;
    const stillAsked = sameClear();
    setClearing(true);
    let wasAsked = false;
    try {
      const cleared = await saveOrAsk(overlay, {
        of: 'credit-clear',
        failed: 'The credits were not cleared',
        wanted: () => mounted.current,
        save: async () => {
          try {
            savedValues.current = await api.saveCreditsProjectValues({});
          } catch (error) {
            // The question about clearing goes first, so the question about the failure is not asked over it.
            if (stillAsked()) {
              wasAsked = true;
              setConfirmingClear(false);
            }
            throw error;
          }
        },
      });
      if (!cleared) return;
      showValues(savedValues.current);
      valuesRefused.current = false;
      forgetSaveReports(overlay, ['credit-values']);
      projectDataChanged();
      notify('Credits cleared for this project.');
      // Left while it ran: the narrator is elsewhere by now, and focus stays with them (#4913).
      if (!wasAsked && !stillAsked()) return;
      setConfirmingClear(false);
      // The button that asked is off now, so focus goes to the first field, once the dialog has let it go.
      setTimeout(() => valueFields.current?.querySelector('input')?.focus());
    } finally {
      setClearing(false);
    }
  };
  const acceptDetected = (key: keyof CreditValues, candidate: DetectedCandidate) => {
    saveValue(key, candidate.value);
  };

  const parts = useMemo(() => (preview ? previewParts(preview) : []), [preview]);

  return (
    <div className="@container flex flex-col gap-4 text-sm">
      <section aria-labelledby="credits-templates-heading" aria-busy={!templatesLoaded} className={CREDITS_SECTION}>
        <h3 id="credits-templates-heading" className={CREDITS_HEADING}>
          Templates
        </h3>
        {!templatesLoaded && (
          <UnreadLine failed={templatesFailed} reading="Reading the templates…" unread="No templates to show." retry={() => readTemplates(true)} />
        )}
        {/* The template's short fields keep a field's width, not the row's, now the editor spans the row (XSE2-11). */}
        <div ref={editor} className={`${CREDITS_FIELDS} flex flex-col gap-3 ${templatesLoaded ? '' : 'opacity-60'}`} data-credits-fields>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              label="Template"
              value={selectedId}
              disabled={busy || !templatesLoaded}
              onChange={(id) => id !== selectedId && guarded(() => setSelectedId(id), { settle: false })}
              fullWidth
              options={[
                // A New draft is in no list yet, and the picker must not go on showing the template it came from.
                ...(templatesLoaded && selectedId === '' ? [{ value: '', label: NEW_TEMPLATE_NAME }] : []),
                ...templates.map((template) => ({ value: template.id, label: templateLabel(template) })),
              ]}
            />
            <Button variant="secondary" size="sm" type="button" disabled={busy || !templatesLoaded} onClick={() => guarded(newTemplate)}>
              New
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={!selected || busy}
              pending={busy}
              onClick={() => guarded(() => selected && !moved.quiet() && void duplicateTemplate(selected.id))}
            >
              Duplicate
            </Button>
            <Button
              variant="danger"
              size="sm"
              type="button"
              disabled={!selected || busy}
              pending={busy}
              aria-haspopup="dialog"
              onClick={() => !moved.quiet() && setConfirmingDelete(selected)}
            >
              Delete
            </Button>
          </div>
          <Field
            label="Name"
            invalid={templatesLoaded && templateDirty && blankName}
            value={draftName}
            disabled={!templatesLoaded || switching}
            onEnter={() => {
              // As the Save template button: off, it says why.
              if (saveBlocked) notify(saveBlocked);
              else if (templatesLoaded && !busy) void saveTemplate();
            }}
            onChange={(value) => {
              setDraftName(value);
              setTemplateDirty(true);
            }}
          />
          <div className="text-[0.82rem] font-medium text-[var(--text-muted)]">
            Kind
            <Select
              label="Kind"
              value={draftKind}
              disabled={!templatesLoaded || switching}
              onChange={(value) => {
                setDraftKind(value);
                setTemplateDirty(true);
              }}
              options={KIND_OPTIONS}
              fullWidth
            />
          </div>
        </div>
        <Field
          label="Body"
          textarea
          disabled={!templatesLoaded || switching}
          value={draftBody}
          onChange={(value) => {
            setDraftBody(value);
            setTemplateDirty(true);
          }}
          hint={BODY_HINT[draftKind] ?? DEFAULT_BODY_HINT}
        />
        {/* The reason's wrapper takes the column's width otherwise. */}
        <div className="self-start">
          <Button variant="primary" type="button" disabled={!templatesLoaded} disabledReason={saveBlocked} pending={busy} onClick={() => void saveTemplate()}>
            Save template
          </Button>
        </div>
      </section>

      <section aria-labelledby="credits-preview-heading" className={CREDITS_SECTION}>
        <h3 id="credits-preview-heading" className={CREDITS_HEADING}>
          Preview
        </h3>
        {preview ? (
          <>
            <p className="m-0 rounded-md bg-[var(--surface)] p-3 whitespace-pre-wrap">
              {parts.map((part, index) =>
                typeof part === 'string' ? (
                  <span key={index}>{part}</span>
                ) : (
                  <Highlight key={index} kind="Review">
                    [{part.token}]
                  </Highlight>
                ),
              )}
            </p>
            <p style={{ color: 'var(--text-muted)' }}>
              {previewScope && `Shown for ${previewScope.chapter}, one of ${plural(previewScope.count, 'chapter')}. `}
              {plural(preview.words, 'word')}
              {preview.unresolved.length > 0 &&
                ` — ${formatCount(preview.unresolved.length)} unresolved ${pluralWord(preview.unresolved.length, 'token')}: ${preview.unresolved.join(', ')}`}
            </p>
          </>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>{previewProblem ? `Nothing to preview: ${previewProblem}.` : 'Nothing to preview yet.'}</p>
        )}
      </section>

      <section aria-labelledby="credits-values-heading" className={CREDITS_SECTION}>
        <h3 id="credits-values-heading" className={CREDITS_HEADING}>
          Project values
        </h3>
        {!valuesLoaded && <UnreadLine failed={valuesFailed} reading="Reading this project’s values…" unread="No values to show." retry={readValues} />}
        {/* Two short fields to a line once the editor has room for them (XSE2-11). */}
        <div
          ref={valueFields}
          onBlur={(event) => {
            // Leaving the values, not moving from one of them to the next.
            if (event.currentTarget.contains(event.relatedTarget)) return;
            typedAt.current = 0;
            endWait.current?.();
          }}
          aria-busy={!valuesLoaded}
          className={`grid gap-3 @lg:grid-cols-2 ${valuesLoaded ? '' : 'opacity-60'}`}
        >
          {VALUE_FIELDS.map(({ key, label }) => {
            const candidate = detected.find((item) => item.token === detectedToken(key));
            const currentValue = values[key] ?? '';
            return (
              <div key={key} data-credit-value>
                <Field label={label} value={currentValue} disabled={!valuesLoaded} readOnly={clearing} onChange={(value) => saveValue(key, value)} />
                {candidate && !currentValue && (
                  <p className="mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      Detected from {candidate.source}: “{candidate.value}”{candidate.confidence === 'low' ? ' (check this)' : ''}.
                    </span>
                    <IconButton
                      action="useSuggestion"
                      size="sm"
                      className="flex-none"
                      disabledReason={clearing ? STILL_CLEARING : undefined}
                      onClick={(event) => {
                        // This line goes with the press: focus moves to the field it filled.
                        event.currentTarget.closest('[data-credit-value]')?.querySelector('input')?.focus();
                        acceptDetected(key, candidate);
                      }}
                    />
                  </p>
                )}
              </div>
            );
          })}
          {/* The narrator name has one place to type it, so here it is text and a way there. */}
          {/* The top margin is a Field's in this grid, so the label stands level with the one beside it. */}
          <div className="mt-3 min-w-0" data-credits-narrator>
            <span className={FIELD_LABEL_CLASSES}>Narrator</span>
            <p className="m-0 mt-1 flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 text-sm font-normal text-[var(--text)]">
              {narrator === undefined ? (
                <span className="text-[var(--text-muted)]">Reading your settings&hellip;</span>
              ) : narrator.name ? (
                <span className="flex max-w-full min-w-0 gap-1">
                  <bdi className="truncate" title={narrator.name}>
                    {narrator.name}
                  </bdi>
                  <span className="flex-none text-[var(--text-muted)]">· {narrator.own ? 'this project' : 'all projects'}</span>
                </span>
              ) : (
                <StatusBadge tone="warning" label="Not set" />
              )}
              <Button variant="link" size="sm" type="button" className="flex-none" onClick={onChangeNarrator}>
                {narrator?.name === '' ? 'Add narrator name' : 'Change narrator name'}
              </Button>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="danger"
            className="flex-none"
            type="button"
            disabled={!VALUE_FIELDS.some(({ key }) => values[key]) || savingValues}
            onClick={() => setConfirmingClear(true)}
          >
            Clear credits
          </Button>
          {/* Said once the question about the clear has been closed (the question says its own), beside the button the focus goes back to, so no field moves (#4986). */}
          <p role="status" className={clearing && !confirmingClear ? 'm-0 min-w-0 text-xs text-[var(--text-muted)]' : 'sr-only'}>
            {clearing && !confirmingClear ? STILL_CLEARING : ''}
          </p>
        </div>
      </section>

      {confirmingDelete && (
        <ConfirmDialog
          title={`Delete “${isolatedIfRtl(confirmingDelete.name, 'ltr')}”?`}
          body="It is deleted for all your projects and cannot be brought back, even if it came with the app. Text typed for it goes too."
          confirmLabel="Delete template"
          confirmVariant="danger"
          focusCancel
          confirm={() => {
            setConfirmingDelete(undefined);
            void deleteTemplate(confirmingDelete.id);
          }}
          cancel={() => setConfirmingDelete(undefined)}
        />
      )}

      {confirmingClear && (
        <ConfirmDialog
          title="Clear this project's credits?"
          body={`This removes the credit values saved for this project: ${CLEARED_FIELDS}. The narrator name stays. The credit templates in your library stay, and the credits show their [Tokens] to fill in again.`}
          confirmLabel="Clear credits"
          confirmVariant="danger"
          pending={clearing}
          confirm={() => void clearValues()}
          cancel={() => setConfirmingClear(false)}
        />
      )}

      <RetailSamplePanel notify={notify} />
    </div>
  );
}
