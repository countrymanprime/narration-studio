import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DefinitionSource } from '../../../api/contracts/system';
import { Radio } from '../../primitives/RadioGroup';
import { IconButton } from '../../primitives/IconButton';
import { HelpButton } from '../../primitives/HelpButton';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { overlay } from '../../../overlay/overlayService';
import { statusLabel, statusTone } from '../../../kinds/statusTone';
import { StatusBadge } from '../../primitives/StatusBadge';
import { installPill } from '../installPill';
import { useSettingsStore } from '../data/SettingsStore';
import { computerValue } from '../data/values';
import { useAssetsStore, type AssetStatus } from '../models/AssetsStore';
import { rowOf } from '../registry/rows';
import { useSettingsHost } from '../row/SettingsHost';
import { useMwKeyStatus, useNetwork } from './mwKeyStatus';

/** The local dictionary as the asset list reports it, or `absent` when the catalog has none. */
type LocalDictionaryState = AssetStatus | 'absent';
/** The online service: `online`, `offline` (no network), or `no_key` (online, but no key is saved for it). */
type OnlineServiceState = 'online' | 'offline' | 'no_key';

const REMOVE_TOPIC = 'dictionary-remove';

const SOURCES: { value: DefinitionSource; label: string }[] = [
  { value: 'web', label: 'Web page. Opens the dictionary site.' },
  { value: 'local', label: 'Local dictionary. Shows definitions and pronunciations inline.' },
  { value: 'api', label: 'Online service. Shows definitions inline when online.' },
];

// The dictionary's short words; its tone comes from the shared install pill (../installPill.ts).
const DICTIONARY_LABEL: Record<LocalDictionaryState, string> = {
  installed: 'Installed',
  missing: 'Not installed',
  repair: 'Needs repair',
  downloading: 'Downloading',
  verifying: 'Checking',
  failed: 'Download failed',
  unavailable: 'Not available',
  absent: 'Not available',
};

/** The three sources, the local dictionary installed or not with Download or Remove, and the online service's state. Takes props only. */
function DefinitionsView({
  source,
  onSource,
  dictionary,
  percent,
  busy,
  onDownload,
  onRemove,
  service,
  failure,
}: {
  source: DefinitionSource;
  onSource: (source: DefinitionSource) => void;
  dictionary: LocalDictionaryState;
  /** The download's real percent while `dictionary` is `downloading`. */
  percent?: number;
  /** A removal is in flight, or the list is not read yet. */
  busy: boolean;
  onDownload: () => void;
  onRemove: () => void;
  service: OnlineServiceState;
  /** Why the last download failed, in the host's words: it lasts, so a "?" beside the badge keeps it. */
  failure?: string;
}) {
  const badge = { tone: installPill(dictionary).tone, label: DICTIONARY_LABEL[dictionary] };
  const running = dictionary === 'downloading' || dictionary === 'verifying';
  const extras: Partial<Record<DefinitionSource, ReactNode>> = {
    local: (
      <>
        <StatusBadge tone={badge.tone} label={dictionary === 'downloading' && percent !== undefined ? `${badge.label} ${percent}%` : badge.label} />
        {failure && <HelpButton label="Why the dictionary download failed">{failure}</HelpButton>}
        {dictionary === 'installed' ? (
          <IconButton action="remove" label="Remove the local dictionary" variant="danger" size="sm" pending={busy} onClick={onRemove} />
        ) : dictionary === 'absent' || dictionary === 'unavailable' ? null : (
          <IconButton action="download" label="Download the local dictionary" size="sm" pending={busy || running} onClick={onDownload} />
        )}
      </>
    ),
    api: <StatusBadge tone={statusTone(service)} label={statusLabel(service)} />,
  };
  return (
    <div className="space-y-2.5" role="group" aria-label="Show definitions from">
      {SOURCES.map((option) => (
        // The radio's label wraps in the left cell; its badge and button keep a cell at the right, so they never drop under the radio
        // (alignment audit XSE2-15).
        <div key={option.value} className="grid min-h-[var(--button-height-sm)] grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <Radio
            name="definition-source"
            value={option.value}
            label={option.label}
            checked={source === option.value}
            onCheckedChange={() => onSource(option.value)}
          />
          <span className="flex items-center justify-end gap-2">{extras[option.value]}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The body of "Show definitions from": `Script.definition_source` for every project (the Words tab writes the same setting), the local
 * dictionary from the asset list with Download or Remove, and whether the online service can answer: the network, and a saved key for it.
 */
export function DefinitionsBody() {
  const row = rowOf('voice.dict')!;
  const store = useSettingsStore();
  const assets = useAssetsStore();
  const { notify } = useSettingsHost();
  const network = useNetwork();
  const { status: key } = useMwKeyStatus();
  const [removing, setRemoving] = useState(false);
  const { global } = store.fieldsOf(row);
  const source = computerValue(row, global) as DefinitionSource;
  const view = assets.views.find((candidate) => candidate.item.kind === 'dictionary');
  const listed = Boolean(assets.catalog);

  // The download is followed by the assets store; this says so once, when it ends well.
  const before = useRef<AssetStatus | undefined>(undefined);
  useEffect(() => {
    const now = view?.status;
    if ((before.current === 'downloading' || before.current === 'verifying') && now === 'installed') notify('Local dictionary downloaded.');
    before.current = now;
  }, [view?.status, notify]);

  const failure = view?.status === 'failed' ? `The local dictionary could not be downloaded: ${view.failure}` : '';
  useErrorToast(failure);

  if (!global) return null;
  const state: LocalDictionaryState = view?.status ?? (listed ? 'absent' : 'missing');
  const choose = (next: DefinitionSource) => void store.write(row, 'global', next === row.def ? null : next);
  const remove = async () => {
    if (!view || removing) return;
    setRemoving(true);
    overlay.dismissTopic(REMOVE_TOPIC);
    const refused = await assets.remove(view.item);
    // Raised here and not by the row, so a refusal that lands after the narrator left is still told.
    if (refused) overlay.toast(`The local dictionary could not be removed: ${refused}`, { tone: 'error', topic: REMOVE_TOPIC });
    else notify('Local dictionary removed.');
    setRemoving(false);
  };

  return (
    <DefinitionsView
      source={source}
      onSource={choose}
      dictionary={state}
      percent={view?.status === 'downloading' ? view.percent : undefined}
      busy={removing || !listed}
      onDownload={() => {
        overlay.dismissTopic(REMOVE_TOPIC);
        if (view) void assets.install(view.item);
      }}
      onRemove={() => void remove()}
      service={!network ? 'offline' : key && !key.present ? 'no_key' : 'online'}
      failure={failure}
    />
  );
}
