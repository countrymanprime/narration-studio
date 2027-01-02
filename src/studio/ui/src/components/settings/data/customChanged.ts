import { useEffect, useMemo, useRef, useState } from 'react';
import { bindingsFromKeymap } from '../../../input/keymap';
import { keymapFromOverridesText } from '../../../input/useUserKeymap';
import { useBrowserSettingsVersion } from '../../../browserSettings';
import { usePort } from '../../../ports/usePort';
import type { PortOf } from '../../../ports';
import type { DeliveryProfilesState } from '../../../types';
import { DELIVERY_PROFILES_CHANGED, optionValue } from '../DeliveryProfilesPanel';
import { MODELS_FOLDER_CHANGED } from '../models/AssetsStore';
import { useChapterSync } from '../../../hooks/useChapterSync';
import type { VoiceTracksState } from '../../../api/contracts/voiceTracks';
import { subscribeRateBasis } from '../../schedule/useEffectiveWph';
import { useTips } from '../../../tips/useFirstUseTip';
import { useVoiceSetup } from '../../engine/voiceLayout';
import { onEngineChanged } from './engineSignal';
import { onProjectDataChanged } from './projectDataSignal';
import { needsProject } from '../registry/projectNeeds';
import { rowOf } from '../registry/rows';
import { isChosen, PANEL_ROWS, type PanelFields } from '../registry/panelFields';
import { useHasProject } from '../row/SettingsHost';
import { BROWSER_CHANGED } from './browserValues';
import type { ReadSettings } from './values';

/** What a probe may look at: the ports it reads through, the fields the page already read, and the delivery profiles (read once per pass). */
export type ProbeContext = {
  api: PortOf<'system'> &
    PortOf<'dawChoice'> &
    PortOf<'deliveryProfiles'> &
    PortOf<'production'> &
    PortOf<'assets'> &
    PortOf<'storyBible'> &
    PortOf<'marks'> &
    PortOf<'credits'> &
    PortOf<'chapterTrackMap'>;
  settings: ReadSettings;
  delivery: () => Promise<DeliveryProfilesState>;
};

/** Whether the narrator chose a value, in the computer's layer or this project's, for some field the panel draws. */
const panelChosen = (settings: ReadSettings, { tool, wanted }: PanelFields): boolean =>
  [settings.global?.[tool], settings.project?.[tool]].some((fields) => fields?.some((field) => isChosen(field) && wanted(field.key)) === true);

/**
 * A row with a custom body has no host field to compare with its default. It is listed here instead, with a probe that says whether the
 * value it edits differs from the default, readable without the body being on screen (the Changed filter lists rows of every category).
 * A row with a host field needs no entry; a row kept by this window is in `BROWSER_CHANGED`. `changedCoverage.test.ts` fails for a row that
 * is in none of the three and not in `CHANGED_EXEMPT`.
 */
const keymapText = (settings: ReadSettings): string | undefined => settings.global?.Keymap?.find((field) => field.key === 'overrides')?.effectiveValue;
// A saved document that leaves every key at its default (after a Reset) changes nothing (#4421).
const keysChanged = (text: string | undefined): boolean => Object.keys(bindingsFromKeymap(keymapFromOverridesText(text))).length > 0;

export const CUSTOM_CHANGED: Readonly<Record<string, (context: ProbeContext) => Promise<boolean> | boolean>> = {
  // This project: a voice or Extras is left out of what a new chapter folder is made with (every voice and Extras is the default).
  'daw.newChapter': async ({ api }) => {
    const options = await api.chapterCreateOptions();
    return options.folders && (options.voices.some((voice) => !voice.checked) || !options.extras.checked);
  },
  // This computer: the window zoom is not 100%.
  'look.zoom': async ({ api }) => (await api.windowZoom()).level !== 1,
  // This computer: some command's keys were changed from the default.
  'keys.map': ({ settings }) => keysChanged(keymapText(settings)),
  // This computer: the downloads were moved out of the default folder.
  'models.folder': async ({ api }) => (await api.assetsList()).custom,
  // This project: the schedule uses the narrator's own pace instead of the standard.
  'project.rateBasis': async ({ api }) => (await api.productionPlan()).rateBasis === 'own',
  // This project: it records with something other than REAPER, or has its own delivery profile.
  'daw.engine': async ({ api }) => {
    const { chosen } = await api.dawChoice();
    return chosen !== null && chosen !== 'REAPER';
  },
  // This computer: the Global default is not the profile that ships as the default.
  'delivery.default': async ({ delivery }) => {
    const { globalDefault, shippedDefault } = await delivery();
    return globalDefault.id !== shippedDefault.id || (globalDefault.version ?? '') !== (shippedDefault.version ?? '');
  },
  // The panels of the settings one page reads: some value the narrator chose, in either layer, for a field the panel draws.
  ...Object.fromEntries(Object.entries(PANEL_ROWS).map(([id, panel]) => [id, ({ settings }: ProbeContext) => panelChosen(settings, panel)])),
  // This project: the Story Bible's types are not the default six.
  'project.types': async ({ api }) => api.guideTypesChanged(),
  // This project: the Script page's mark types are not the default six (a read of the file only, so it never migrates old notes).
  'project.marks': async ({ api }) => api.marksTypesChanged(),
  // This computer and this project: a shipped credit template was edited, deleted or added to, or this project has credits values of its own.
  'project.credits': async ({ api }) => api.creditsChanged(),
  // This project: it chose a delivery profile other than the global default.
  'delivery.profile': async ({ delivery }) => {
    const state = await delivery();
    return state.hasProject && state.projectChoice !== null && optionValue(state.projectChoice) !== optionValue(state.globalDefault);
  },
};

/** What the app already holds live, shared with the pages: read without a call, so a change shows at once and never re-runs the probes. */
export type LiveContext = {
  /** The project's voice setup, the same value the Engine panel shows. */
  voiceSetup: VoiceTracksState;
  /** Chapter sync's consent as the host last said it, or undefined before the first answer. */
  syncConsent: string | undefined;
  /** The first-use tips dismissed, or null before the host has said. */
  tipsSeen: ReadonlySet<string> | null;
};

/** Rows whose value the app holds live (`LiveContext`): whether each differs from its default. */
export const LIVE_CHANGED: Readonly<Record<string, (context: LiveContext) => boolean>> = {
  // This project: chapters are voice folders instead of one flat track each.
  'daw.layout': ({ voiceSetup }) => voiceSetup.layout !== 'flat',
  // This project: the narrator turned Chapter sync off (on is what the app recommends, and what the first question offers).
  'daw.sync': ({ syncConsent }) => syncConsent === 'off',
  // This computer: some first-use tip was dismissed.
  'app.tips': ({ tipsSeen }) => (tipsSeen?.size ?? 0) > 0,
};

/** Whether the row of this id can only be changed with a project open. */
const waitsForProject = (id: string): boolean => {
  const row = rowOf(id);
  return row !== undefined && needsProject(row);
};

/** Why a row is not read: `report` shows what the tool says, `action` does something to project data, `unmarked-default` is a setting whose default the host does not mark, `data` is something the narrator entered that has no default to differ from (so it is neither Changed nor reset: closed to three rows, asserted in `changedCoverage.test.ts`). */
export type ExemptKind = 'report' | 'action' | 'unmarked-default' | 'data';

/**
 * Rows with a custom body that Changed does not read. Each says which kind of exemption it is and the specific reason; a row leaves this list
 * when it gets a probe. `changedCoverage.test.ts` holds the list to this shape and to its current size, so it cannot grow silently.
 */
export const CHANGED_EXEMPT: Readonly<Record<string, { kind: ExemptKind; reason: string }>> = {
  'stt.sameWords': {
    kind: 'data',
    reason: 'The words the project’s checks treat as the same are data the narrator added, with no default to differ from; each is removed in its list.',
  },
  'daw.voices': {
    kind: 'data',
    reason:
      'Which character each voice track records is project data the narrator entered, with no default to differ from; it is changed track by track in its own row.',
  },
  'delivery.custom': {
    kind: 'data',
    reason: 'The narrator’s own delivery profiles are data they wrote, with no default to differ from; each is deleted in the profile list.',
  },
  'voice.mwKey': {
    kind: 'data',
    reason: 'The Merriam-Webster key is a secret the narrator pasted, with no default to differ from; it is removed in its own row, which asks first.',
  },
  'daw.capabilities': { kind: 'report', reason: 'A report of what the linked tool can do; nothing here is set.' },
  'project.manuscript': { kind: 'action', reason: 'The import and replace action for the manuscript, which is project data and not a setting.' },
  'project.bibleData': { kind: 'action', reason: 'Deletes Story Bible data; an action, not a setting.' },
  'project.data': { kind: 'action', reason: 'Deletes project data; an action, not a setting.' },
};

/** Whether Changed can tell if this row differs from its default: a host field, a browser reader, a probe, or a stated exemption. */
export const changedIsCovered = (row: { id: string; field?: unknown }): boolean =>
  Boolean(row.field) || row.id in BROWSER_CHANGED || row.id in CUSTOM_CHANGED || row.id in LIVE_CHANGED || row.id in CHANGED_EXEMPT;

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** How long a pass of the probes may run before a new read of the settings starts it again: a host read takes well under this, a probe that never answers never ends. */
export const PROBE_STUCK_MS = 5000;

/**
 * The ids of the custom rows whose value differs from the default, read again when a command's keys change in the host's fields (the only fact the
 * probes read from them), when a settings read follows a probe that failed, when a window-kept setting is written (the zoom body and the zoom
 * keys announce their change too), and on the events the bodies already raise for the engine, the delivery profiles and the
 * Merriam-Webster key. A probe that fails counts as "not changed", so a host that cannot answer lists nothing wrongly. The set keeps its
 * identity when a pass finds the same ids. `usePort` answers the same object for the same api, so `api` below changes only with the api.
 * With no project open the probes of rows that need one are not run: they would read a project that is not there, and such a row cannot be
 * changed from its default (`projectNeeds.ts`).
 */
export function useCustomChanged(settings: ReadSettings): ReadonlySet<string> {
  const system = usePort('system');
  const dawChoice = usePort('dawChoice');
  const delivery = usePort('deliveryProfiles');
  const production = usePort('production');
  const assets = usePort('assets');
  const storyBible = usePort('storyBible');
  const marks = usePort('marks');
  const credits = usePort('credits');
  const trackMap = usePort('chapterTrackMap');
  const api = useMemo(
    () => ({ ...system, ...dawChoice, ...delivery, ...production, ...assets, ...storyBible, ...marks, ...credits, ...trackMap }),
    [system, dawChoice, delivery, production, assets, storyBible, marks, credits, trackMap],
  );
  const { setup: voiceSetup } = useVoiceSetup();
  const chapterSync = usePort('chapterSync');
  const syncConsent = useChapterSync(chapterSync)?.consent;
  const tipsSeen = useTips().seen;
  const hasProject = useHasProject();
  const version = useBrowserSettingsVersion();
  // The probes read the page's fields only for the one fact they use (a command's keys changed), so the effect below runs again when that fact moves, not on
  // every read of a scope: each scope's answer used to start a whole pass of host reads again (#3658).
  const keymapChanged = keysChanged(keymapText(settings));
  // Likewise the panel rows: which of them hold a value the narrator chose is the one fact their probes read, so a save through a panel starts a pass.
  const panelsChosen = Object.entries(PANEL_ROWS)
    .filter(([, panel]) => panelChosen(settings, panel))
    .map(([id]) => id)
    .join(',');
  const latestSettings = useRef(settings);
  latestSettings.current = settings;
  // The last pass of the probes: when it started, with which settings, and how it ended. A pass that failed, or has been out longer than
  // `PROBE_STUCK_MS` (a probe that never answers), is asked again when the settings are read next, which is what the page's Retry does. A pass
  // that is only running is not: the probes read nothing from the scope that arrives meanwhile.
  const lastPass = useRef<{ settings: ReadSettings; startedAt: number; state: 'running' | 'ok' | 'failed' }>({ settings, startedAt: 0, state: 'ok' });
  const [again, setAgain] = useState(0);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const bump = () => setAgain((n) => n + 1);
    const events = [DELIVERY_PROFILES_CHANGED, MODELS_FOLDER_CHANGED];
    for (const name of events) window.addEventListener(name, bump);
    const stop = onEngineChanged(bump);
    const stopBasis = subscribeRateBasis(bump);
    const stopData = onProjectDataChanged(bump);
    return () => {
      for (const name of events) window.removeEventListener(name, bump);
      stop();
      stopBasis();
      stopData();
    };
  }, []);

  useEffect(() => {
    let current = true;
    let profiles: Promise<DeliveryProfilesState> | undefined;
    let failed = false;
    const pass = { settings: latestSettings.current, startedAt: Date.now(), state: 'running' as 'running' | 'ok' | 'failed' };
    lastPass.current = pass;
    const readDelivery = () => (profiles ??= api.deliveryProfiles());
    void Promise.all(
      Object.entries(CUSTOM_CHANGED).map(async ([id, probe]) => {
        if (!hasProject && waitsForProject(id)) return undefined;
        try {
          return (await probe({ api, settings: latestSettings.current, delivery: readDelivery })) ? id : undefined;
        } catch {
          failed = true;
          return undefined;
        }
      }),
    ).then((ids) => {
      if (!current) return;
      pass.state = failed ? 'failed' : 'ok';
      const next = new Set(ids.filter((id): id is string => id !== undefined));
      setChanged((previous) => (sameSet(previous, next) ? previous : next));
    });
    return () => {
      current = false;
    };
  }, [api, keymapChanged, panelsChosen, version, again, hasProject]);

  // A new read of the settings while the last pass has not answered every probe asks the probes again (a pass that answered leaves nothing to ask).
  useEffect(() => {
    const pass = lastPass.current;
    const stuck = pass.state === 'running' && Date.now() - pass.startedAt > PROBE_STUCK_MS;
    if ((pass.state === 'failed' || stuck) && pass.settings !== settings) setAgain((n) => n + 1);
  }, [settings]);

  const live = useMemo(
    () =>
      new Set(
        Object.entries(LIVE_CHANGED).flatMap(([id, differs]) =>
          (hasProject || !waitsForProject(id)) && differs({ voiceSetup, syncConsent, tipsSeen }) ? [id] : [],
        ),
      ),
    [voiceSetup, syncConsent, tipsSeen, hasProject],
  );
  return useMemo(() => (live.size === 0 ? changed : new Set([...changed, ...live])), [changed, live]);
}
