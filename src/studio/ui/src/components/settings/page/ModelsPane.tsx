import { useMemo, useState } from 'react';
import { useReadAgain } from '../../layout/useReadAgain';
import { apiErrorMessage } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import { formatSize } from '../../assets/AssetFacts';
import { Button } from '../../primitives/Button';
import { UnreadLine } from '../../layout/UnreadLine';
import { IconButton } from '../../primitives/IconButton';
import { HelpButton } from '../../primitives/HelpButton';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import { Panel } from '../../primitives/Panel';
import { LoadingRegion, Skeleton } from '../../primitives/Skeleton';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '../../primitives/Table';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import { AnalysisToolsSection } from '../analysis/AnalysisToolsSection';
import { useSettingsStore } from '../data/SettingsStore';
import { ASSET_COLUMNS, AssetRow } from '../models/AssetRow';
import { assetKey, useAssetsStore, type AssetView } from '../models/AssetsStore';
import { planRemoval, settingLabel, usesOf } from '../models/assetUse';
import type { SettingMeta } from '../registry/types';
import { ASSET_FILTERS, assetPages, GROUP_OF_KIND, RECOMMENDED_SET, type AssetGroup } from '../registry/assets';
import { ANALYSIS_KIND } from '../analysis/components';
import { rowOf } from '../registry/rows';
import type { Category } from '../registry/types';
import { useSettingsNav } from '../row/SettingsNav';
import { PaneTitle } from './PaneTitle';
import { RowOf } from './RowOf';
import { plural } from '../../../plural';
import { useSameQuestion } from '../../../hooks/useSameQuestion';

type Filter = 'all' | AssetGroup;
type Notice = { tone: 'error' | 'info'; text: string };

/** One toast topic for what an action on this pane answered, so a newer answer replaces the older one. */
const TOPIC = 'models-pane';
const tell = ({ tone, text }: Notice) => overlay.toast(text, { tone, topic: TOPIC });

const list = (names: readonly string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

function Heading({ category }: { category: Category }) {
  return <PaneTitle title={category.label} blurb={category.blurb} />;
}

/** Why Remove is off: the settings that have no other installed choice to move to, by name (a voice is not a "model"). */
const onlyChoice = (blocked: readonly SettingMeta[]): string =>
  blocked.length > 0 ? `This is the only installed choice for ${list(blocked.map((row) => row.label))}. Download another one first.` : '';

/**
 * Models & downloads: everything the app downloads in one list, from the host's asset registry. Which one a setting uses is chosen in the
 * section that uses it; here a download is started, followed, cancelled, repaired or removed. Removing one a setting has chosen moves that
 * setting to the smallest other installed choice, or is refused when there is none. The table becomes cards below 1020px of the page.
 */
export function ModelsPane({ category, lit = null }: { category: Category; lit?: string | null }) {
  const folderRow = rowOf('models.folder');
  const assets = useAssetsStore();
  const api = usePort('assets');
  const settings = useSettingsStore();
  const { go } = useSettingsNav();
  const [filter, setFilter] = useState<Filter>('all');
  const [removing, setRemoving] = useState<AssetView>();
  // The item whose removal is out, which outlives its question once that is closed (#4913).
  const [removingKey, setRemovingKey] = useState<string>();
  const sameQuestion = useSameQuestion(removing);
  const openFolder = () => {
    api.assetsOpenFolder().catch((failure) => tell({ tone: 'error', text: `The folder could not be opened: ${apiErrorMessage(failure)}` }));
  };

  const { catalog, loadError } = assets;
  const { fieldsOf } = settings;
  const rows = useMemo(() => assets.views.filter((view) => view.item.kind !== ANALYSIS_KIND), [assets.views]);
  const shown = rows.filter((view) => filter === 'all' || GROUP_OF_KIND[view.item.kind] === filter);
  const installed = assets.views.filter((view) => view.status === 'installed').length;
  const usesFor = (view: AssetView) => usesOf(view.item, fieldsOf);
  useReadAgain(Boolean(!catalog && loadError), () => assets.refresh(), { name: 'the list of models', why: loadError });

  if (!catalog && !loadError) {
    return (
      <LoadingRegion label="Loading models and downloads" status="Reading the models on this computer…" className="flex flex-col gap-3">
        <Heading category={category} />
        {[0, 1, 2, 3, 4].map((index) => (
          <Skeleton key={index} tall />
        ))}
      </LoadingRegion>
    );
  }
  if (!catalog) {
    // The toast says why; the frame keeps the list's place, with a line that stays and the ways on.
    return (
      <div className="flex flex-col gap-3">
        <Heading category={category} />
        <div className="flex flex-wrap items-center gap-2">
          <UnreadLine failed reading="Reading the models…" unread="No models to show." retry={() => assets.refresh()} />
          <IconButton action="openFolder" size="sm" onClick={openFolder} />
        </div>
      </div>
    );
  }

  const recommended = RECOMMENDED_SET.map((ref) => assets.viewOf(ref)).filter((view): view is AssetView => view !== undefined);
  const recommendedBusy = recommended.some((view) => view.status === 'downloading' || view.status === 'verifying');
  const downloadRecommended = () => {
    for (const view of recommended) if (view.status === 'missing' || view.status === 'failed' || view.status === 'repair') void assets.install(view.item);
  };

  const confirmRemove = async () => {
    if (!removing || removingKey !== undefined) return;
    const target = removing;
    const name = target.item.displayName;
    const stillAsked = sameQuestion();
    const plan = planRemoval(usesFor(target), target.item, fieldsOf, assets.viewOf);
    if (plan.blocked.length > 0) {
      setRemoving(undefined);
      tell({
        tone: 'error',
        text: `${name} was not removed. It is the only installed choice for ${list(plan.blocked.map((row) => row.label))}. Download another one first, then remove this one.`,
      });
      return;
    }
    setRemovingKey(assetKey(target.item));
    const refused = await assets.remove(target.item);
    if (refused !== undefined) {
      tell({ tone: 'error', text: `${name} was not removed. ${refused}` });
    } else {
      const changes = plan.moves.map((move) => {
        const { row, scope } = move.use;
        // A computer value equal to the default is cleared, as the setting's own row does.
        return { row, scope, value: scope === 'global' && move.to === row.def ? null : move.to, label: settingLabel(move.use), move };
      });
      const saved = await settings.writeAll(changes, 'Some uses were not moved');
      const moved = changes.filter((change) => saved.has(change)).map((change) => `${change.label} now uses ${change.move.toLabel}`);
      const failed = changes.filter((change) => !saved.has(change)).map((change) => change.label);
      const text = [
        `${name} removed.`,
        ...moved.map((sentence) => `${sentence}.`),
        failed.length > 0 ? `${list(failed)} could not be moved and still point at it.` : '',
      ]
        .filter(Boolean)
        .join(' ');
      tell({ tone: failed.length > 0 ? 'error' : 'info', text });
    }
    setRemovingKey(undefined);
    if (stillAsked()) setRemoving(undefined);
  };

  const removingUses = removing ? usesFor(removing) : [];
  const removingSize = removing ? formatSize(removing.item.diskSize || removing.item.downloadSize) : '';
  const removeBody = removing
    ? removingUses.length > 0
      ? `${planRemoval(removingUses, removing.item, fieldsOf, assets.viewOf)
          .moves.map((move) => `${settingLabel(move.use)} switches to ${move.toLabel}.`)
          .join(' ')} ${removingSize} is freed. You can download it again.`
      : `${removingSize} is freed. You can download it again.`
    : '';

  return (
    <div className="flex flex-col gap-3.5">
      <Heading category={category} />
      <Panel label="Disk use">
        <div data-disk className="flex items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 gap-y-1">
            <span>
              <b>{catalog.totalInstalledBytes > 0 ? formatSize(catalog.totalInstalledBytes) : '0 MB'}</b> used by {plural(installed, 'item')}
            </span>
          </div>
        </div>
      </Panel>
      {folderRow && (
        <Panel flush>
          <RowOf row={folderRow} flash={lit === folderRow.id} />
        </Panel>
      )}
      {rows.every((view) => view.status !== 'installed') && (
        <Panel label="Nothing is downloaded yet">
          <div className="flex flex-col items-start gap-2.5">
            <span className="flex items-center gap-2">
              <b>Nothing is downloaded yet</b>
              <HelpButton label="About the recommended set">
                The app needs a transcription model to check recordings and a voice to preview names. The recommended pair is about 600 MB.
              </HelpButton>
            </span>
            <Button pending={recommendedBusy} onClick={downloadRecommended}>
              Download the recommended set
            </Button>
          </div>
        </Panel>
      )}
      <ToggleGroup
        label="Show"
        look="segmented"
        value={filter}
        onChange={(next) => setFilter(next as Filter)}
        options={ASSET_FILTERS}
        className="max-w-full self-start overflow-x-auto whitespace-nowrap"
      />
      <Table
        label="Models, voices and tools"
        columns={ASSET_COLUMNS}
        className="@max-[1020px]:block @max-[1020px]:[&_tbody]:block @max-[1020px]:[&_thead]:sr-only"
      >
        <TableHead>
          <TableRow>
            <TableHeader>Name, type and size</TableHeader>
            <TableHeader>Status</TableHeader>
            <TableHeader>Used by</TableHeader>
            <TableHeader hiddenLabel="Actions" />
          </TableRow>
        </TableHead>
        <TableBody>
          {shown.map((view) => {
            const uses = view.status === 'installed' || view.status === 'repair' ? usesFor(view) : [];
            return (
              <AssetRow
                key={assetKey(view.item)}
                view={view}
                pages={assetPages(view.item)}
                inUse={uses.map(settingLabel)}
                // A question that could only be refused is not asked (#4468).
                removeRefusal={onlyChoice(planRemoval(uses, view.item, fieldsOf, assets.viewOf).blocked)}
                go={go}
                install={() => void assets.install(view.item)}
                cancel={() => void assets.cancel(view.item)}
                remove={() => {
                  overlay.dismissTopic(TOPIC);
                  setRemoving(view);
                }}
                dismiss={() => assets.dismissFailure(view.item)}
                verify={() => void assets.verify(view.item)}
              />
            );
          })}
        </TableBody>
      </Table>
      <AnalysisToolsSection bare />
      <span className="sr-only" role="status" aria-live="polite">
        {assets.announcement}
      </span>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.item.displayName}?`}
          body={removeBody}
          confirmLabel="Remove"
          confirmVariant="danger"
          pending={removingKey === assetKey(removing.item)}
          blocked={removingKey !== undefined && removingKey !== assetKey(removing.item) ? 'Another removal is still running.' : ''}
          confirm={() => void confirmRemove()}
          cancel={() => setRemoving(undefined)}
          // The row's Remove is gone once it is removed: focus goes to what the row offers now (#4468).
          returnFocus={() => document.querySelector<HTMLElement>(`[data-asset="${assetKey(removing.item)}"] button`)}
        />
      )}
    </div>
  );
}
