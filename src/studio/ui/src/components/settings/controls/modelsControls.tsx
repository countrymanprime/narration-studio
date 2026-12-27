import type { ComponentType } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { usePort } from '../../../ports/usePort';
import { IconButton } from '../../primitives/IconButton';
import { HelpButton } from '../../primitives/HelpButton';
import { StatusBadge } from '../../primitives/StatusBadge';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { Skeleton } from '../../primitives/Skeleton';
import { ModelsFolderControl, OldCopyOffer } from '../models/ModelsFolder';
import { useAssetsStore } from '../models/AssetsStore';

/** Models folder: the folder in use, Change location (with the way back to the default), and the old copy's offer while one waits. */
function ModelsFolderBody() {
  const { catalog } = useAssetsStore();
  const api = usePort('assets');
  const open = () => {
    api.assetsOpenFolder().catch((failure) => overlay.toast(`The folder could not be opened: ${apiErrorMessage(failure)}`, { tone: 'error' }));
  };
  // What is wrong with the folder in the settings lasts, so a badge beside the buttons keeps it after the toast has gone.
  useErrorToast(catalog?.folderNote);
  if (!catalog) return <Skeleton className="w-80 max-w-full" />;
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <code dir="ltr" data-models-folder className="font-['IBM_Plex_Mono',ui-monospace,monospace] text-[0.75rem] [overflow-wrap:anywhere]">
        {catalog.cacheRoot}
      </code>
      <span className="flex flex-wrap items-center gap-1.5">
        <IconButton action="openFolder" size="sm" className="flex-none" onClick={open} />
        <ModelsFolderControl />
        {catalog.folderNote && (
          <>
            <StatusBadge tone="warning" label="Folder problem" />
            <HelpButton label="What is wrong with the models folder">{catalog.folderNote}</HelpButton>
          </>
        )}
      </span>
      <OldCopyOffer />
    </div>
  );
}

export const MODELS_CONTROLS: Record<string, ComponentType> = { 'models.folder': ModelsFolderBody };
