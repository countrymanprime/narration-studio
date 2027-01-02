import { plural } from '../../plural';
import { isolatedIfRtl } from '../../visibleText';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { goneForGood } from '../../studio/commands/renames';
import { PROJECT_CHANGED } from '../../studio/journal/createJournal';
import { createInOrder } from '../../inOrder';
// What the rebuilt Script page (`page/ScriptPage.tsx`) reads from the host beyond its data layer (`page/data/`): the credits cards'
// templates, previews, setup state and retail sample (re-homed unchanged from the old page, D22), the Words tab's host (`WordsHost`) and
// the Define marks dialog's save. No file under `page/` names a port (`page/data/noHostCalls.test.ts`), and `page/data/` is the earlier
// slices', so these hooks sit beside the page as `usePronunciationSources` sits beside the Story Bible tab.

import { onProjectDataChanged } from '../settings/data/projectDataSignal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CreditsRenderResult, CreditsSetupState, CreditTemplate, RetailSample } from '../../api/contracts/credits';
import type { MarkType } from '../../api/contracts/marks';
import type { Marks, MarksApi } from '../../types';
import { apiErrorMessage } from '../../api/errorMessage';
import { overlay } from '../../overlay/overlayService';
import { useOwnToasts } from '../../hooks/useErrorToast';
import { saveOrAsk } from '../layout/saveOrAsk';
import { usePort } from '../../ports/usePort';
import { definitionSourceOf, definitionSourceSchema } from '../../api/schemas/settings';
import type { DefinitionSource, WordsHost } from './page/rail/words/wordsHost';

export type ScriptCredits = {
  /** The first opening and the first closing template's preview; absent when the library has no template of that kind. */
  previews: { opening?: CreditsRenderResult; closing?: CreditsRenderResult };
  /** Whether to show the setup banner and what the dialog asks; undefined until read, or when the read failed. */
  setup: CreditsSetupState | undefined;
  setSetup: (next: CreditsSetupState) => void;
  retailSample: RetailSample | null;
};

/**
 * The credits cards' reads, as the old Script page made them: secondary reads, so a failure leaves the cards or the sample marker out
 * rather than blocking the manuscript. The previews are read again after the setup dialog saves.
 */
export function useScriptCredits(): ScriptCredits {
  const credits = usePort('credits');
  const [templates, setTemplates] = useState<CreditTemplate[]>([]);
  const [previews, setPreviews] = useState<ScriptCredits['previews']>({});
  const [setup, setSetupState] = useState<CreditsSetupState>();
  const [retailSample, setRetailSample] = useState<RetailSample | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    credits.creditsTemplates().then(
      (list) => live && setTemplates(list),
      () => live && setTemplates([]),
    );
    credits.creditsRetailSample().then(
      (answer) => live && setRetailSample(answer.sample),
      () => live && setRetailSample(null),
    );
    const readSetup = () =>
      void credits.creditsSetupState().then(
        (state) => {
          if (!live) return;
          setSetupState(state);
          setRound((n) => n + 1);
        },
        () => live && setSetupState(undefined),
      );
    readSetup();
    // A save that ends after its dialog was left changes what is missing, and what the cards read (#4497).
    const stop = onProjectDataChanged(readSetup);
    return () => {
      live = false;
      stop();
    };
  }, [credits]);

  const opening = templates.find((template) => template.kind === 'opening');
  const closing = templates.find((template) => template.kind === 'closing');
  useEffect(() => {
    let live = true;
    void Promise.all([
      opening ? credits.creditsPreview(opening.body).catch(() => undefined) : undefined,
      closing ? credits.creditsPreview(closing.body).catch(() => undefined) : undefined,
    ]).then(([openingPreview, closingPreview]) => live && setPreviews({ opening: openingPreview, closing: closingPreview }));
    return () => {
      live = false;
    };
  }, [credits, opening, closing, round]);

  const setSetup = useCallback((next: CreditsSetupState) => {
    setSetupState(next);
    setRound((n) => n + 1);
  }, []);

  return { previews, setup, setSetup, retailSample };
}

const DEFINITION_TOOL = 'Script';
const DEFINITION_KEY = 'definition_source';
/** Where the definition source was kept per viewer before it became a host setting: read once, moved to the host, then removed. */
const LEGACY_DEFINITION_SOURCE_KEY = 'narration.script.definitions';

function legacyDefinitionSource(): DefinitionSource | undefined {
  try {
    const parsed = definitionSourceSchema.safeParse(window.localStorage.getItem(LEGACY_DEFINITION_SOURCE_KEY));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function forgetLegacyDefinitionSource() {
  try {
    window.localStorage.removeItem(LEGACY_DEFINITION_SOURCE_KEY);
  } catch {
    // Storage that cannot be reached cannot be read either, so the key is never moved twice.
  }
}

/**
 * The definition source as the host holds it (Script.definition_source), so a choice made in Settings shows here and one made here shows
 * there. It is read on mount and whenever the window comes back into focus. A source this viewer kept in localStorage before is written to
 * the host once, when the host holds none; the key is removed once the host holds a source, so a failed write is tried again next time.
 */
export function useDefinitionSource(): [DefinitionSource, (source: DefinitionSource) => void] {
  const system = usePort('system');
  const [source, setSource] = useState<DefinitionSource>('web');
  const shown = useRef<DefinitionSource>('web');
  // Each read and each choice takes a turn; a read that answers after a newer turn is dropped.
  const turn = useRef(0);
  const show = useCallback((next: DefinitionSource) => {
    shown.current = next;
    setSource(next);
  }, []);

  useEffect(() => {
    const read = async () => {
      const mine = ++turn.current;
      try {
        const settings = await system.settingsForScope('global');
        const held = settings.Script?.some((field) => field.key === DEFINITION_KEY && field.isSet) ?? false;
        const legacy = legacyDefinitionSource();
        if (legacy && !held) {
          await system.saveSettings(DEFINITION_TOOL, 'global', { [DEFINITION_KEY]: legacy });
          forgetLegacyDefinitionSource();
          if (mine === turn.current) show(legacy);
          return;
        }
        if (held) forgetLegacyDefinitionSource();
        if (mine === turn.current) show(definitionSourceOf(settings));
      } catch {
        // The menu keeps what it shows, and the next focus reads again.
      }
    };
    void read();
    const onFocus = () => void read();
    window.addEventListener('focus', onFocus);
    return () => {
      turn.current += 1;
      window.removeEventListener('focus', onFocus);
    };
  }, [system, show]);

  // A failed save is tried once more, then asked about; Cancel puts the menu back (#5046).
  const { alive } = useOwnToasts();
  const choose = useCallback(
    (next: DefinitionSource): void => {
      const before = shown.current;
      const mine = ++turn.current;
      show(next);
      void saveOrAsk(overlay, {
        of: 'definition-source',
        failed: 'The definition source could not be saved',
        wanted: () => alive.current,
        save: () => system.saveSettings(DEFINITION_TOOL, 'global', { [DEFINITION_KEY]: next }),
      }).then((saved) => {
        if (!saved && mine === turn.current) show(before);
      });
    },
    [system, show, alive],
  );
  return [source, choose];
}

/** The Words tab's host: the narrator's definition source (a host setting), the online entry and the web look-ups. A source's candidate is asked
 * by the Story Bible's own row (`NamePronunciation`), which the Words card renders (#2595). */
export function useWordsHost(): WordsHost {
  const online = usePort('pronunciationOnline');
  const lookup = usePort('pronunciationLookup');
  const [definitionSource, setDefinitionSource] = useDefinitionSource();
  return useMemo(
    () => ({
      definitionSource,
      setDefinitionSource,
      onlineDefinition: (word) => online.pronunciationOnlineLookup(word),
      async openLookup(source, word) {
        try {
          await lookup.pronunciationLookupOpen(source, word);
        } catch (error) {
          overlay.toast(apiErrorMessage(error), { tone: 'error' });
        }
      },
    }),
    [definitionSource, setDefinitionSource, online, lookup],
  );
}

/** The saves of the mark types, and their Undos, run one after another, so each reads the list the one before it left. */
const saveInOrder = createInOrder();

/** Whether a refused restore can never succeed: the type or one of its marks is there again. Any other refusal the narrator can put right. */
async function cannotReturn(marks: Pick<MarksApi, 'marksList'>, type: MarkType, its: Marks['marks']): Promise<boolean> {
  const now = await marks.marksList().catch(() => null);
  return !!now && (now.types.some((other) => other.key === type.key) || now.marks.some((mark) => its.some((was) => was.id === mark.id)));
}

/** The Define marks dialog's save: the host answers the types as it now has them, and the page's marks are read again. Null when refused. */
export function useSaveMarkTypes(reload: () => void): (types: MarkType[], removeUses: boolean) => Promise<MarkType[] | null> {
  const marks = usePort('marks');
  const journal = useJournalOrOwn();
  return useCallback(
    (types, removeUses) => {
      // Taken at the press: a save that waits its turn must not land in a project opened meanwhile.
      const stillOpen = journal.mark();
      const refused = (error: unknown) => {
        overlay.toast(apiErrorMessage(error), { tone: 'error' });
        return null;
      };
      return saveInOrder(async () => {
        try {
          // A save that removes a type is one history entry, so Undo brings back the type and every mark that went with it (#4531).
          const before = await marks.marksList();
          if (!(await stillOpen())) return null;
          const gone = before.types.filter((type) => !types.some((kept) => kept.key === type.key));
          const [removed] = gone;
          if (gone.length !== 1 || !removed) {
            const answer = await marks.marksSaveTypes(types, removeUses);
            reload();
            return answer.types;
          }
          const index = before.types.indexOf(removed);
          const its = before.marks.filter((mark) => mark.type === removed.key);
          const withMarks = its.length > 0 ? ` and ${plural(its.length, 'mark')}` : '';
          const done = await journal.act<MarkType[]>({
            label: `Removed the mark type “${isolatedIfRtl(removed.name)}”${withMarks}`,
            touches: ['marks'],
            run: async () => {
              try {
                const answer = await marks.marksSaveTypes(types, removeUses);
                return { ok: true, value: answer.types };
              } catch (error) {
                return { ok: false, refusal: { code: 'host_refused', reason: apiErrorMessage(error) } };
              }
            },
            undo: (_saved, undoStillOpen) =>
              saveInOrder(async () => {
                if (undoStillOpen && !(await undoStillOpen())) return PROJECT_CHANGED;
                try {
                  await marks.marksRestoreType(removed, index, its);
                  reload();
                  return { ok: true, value: null };
                } catch (error) {
                  const why = apiErrorMessage(error);
                  const reason = `“${isolatedIfRtl(removed.name)}” was not put back: ${why}${/[.!?]$/.test(why) ? '' : '.'}`;
                  if (await cannotReturn(marks, removed, its)) return goneForGood(reason);
                  return { ok: false, refusal: { code: 'host_refused', reason } };
                }
              }),
          });
          reload();
          if (!done.ok) return refused(new Error(done.refusal.reason));
          const entry = done.value.id;
          overlay.toastUndo(
            `Removed “${isolatedIfRtl(removed.name)}”${withMarks}.`,
            async () => {
              const undone = await journal.undo(entry);
              return undone.ok ? { ok: true as const } : undone;
            },
            { entry },
          );
          return done.value.value;
        } catch (error) {
          return refused(error);
        }
      });
    },
    [marks, reload, journal],
  );
}
