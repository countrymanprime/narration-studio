import { useState } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { usePendingAction } from '../../../hooks/usePendingAction';
import { usePort } from '../../../ports/usePort';
import { Button } from '../../primitives/Button';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import type { Notify } from '../../primitives/Toast';
import { useSameQuestion } from '../../../hooks/useSameQuestion';
import { CLEAR_DATA_SAYS } from '../../production/replaceClears';
import { useCloseWhenEnded, useRequestOut } from '../../../hooks/useRequestOut';
import { useChapterTrackProject } from '../../chapterTracks/ChapterTrackState';

/** The Clear button and its confirm, without a panel: the Settings page's Clear derived data row draws this. */
export function ClearProjectData({
  notify,
  onProjectDataCleared,
  label,
}: {
  notify: Notify;
  onProjectDataCleared: (stay?: boolean) => Promise<void>;
  label: string;
}) {
  const manuscript = usePort('manuscript');
  const [confirming, setConfirming] = useState(false);
  const clearing = usePendingAction();
  const sameQuestion = useSameQuestion(confirming);
  const requests = useRequestOut(manuscript);
  // By project: another project's clear is not this one's.
  const clearKey = `project-data-clear:${useChapterTrackProject() ?? ''}`;
  const held = confirming && !clearing.isPending('clear') && requests.isOut(clearKey) ? [clearKey] : [];
  useCloseWhenEnded(requests, held, () => setConfirming(false));
  return (
    <>
      <Button variant="danger" onClick={() => setConfirming(true)}>
        {label}
      </Button>
      {confirming && (
        <ConfirmDialog
          title="Clear this project’s data?"
          body={CLEAR_DATA_SAYS}
          confirmLabel="Clear project data"
          confirmVariant="danger"
          focusCancel
          pending={clearing.isPending('clear')}
          blocked={held.length > 0 ? 'This project’s data is still being cleared.' : ''}
          confirm={() =>
            void clearing.run('clear', async () => {
              const stillAsked = sameQuestion();
              try {
                await requests.during(clearKey, () => manuscript.clearProjectData());
                // A question left while it ran does not move the narrator when it ends (#4913).
                const stay = !stillAsked();
                setConfirming(false);
                notify('This project’s data is cleared.');
                await onProjectDataCleared(stay);
              } catch (error) {
                notify(`This project’s data was not cleared: ${apiErrorMessage(error)}`, 'error');
              }
            })
          }
          cancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
