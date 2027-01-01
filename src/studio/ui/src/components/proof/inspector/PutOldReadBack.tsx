import { useState } from 'react';
import type { Finding } from '../../../types';
import { useApi } from '../../../api/ApiContext';
import { apiErrorMessage } from '../../../api/errorMessage';
import { overlay } from '../../../overlay/overlayService';
import { Button } from '../../primitives/Button';

/** For a retake that was used (#5114): the way back, which works after a restart, when the DAW's own history is gone. */
export function PutOldReadBack({ finding, disabled, onDone }: { finding: Finding; disabled: boolean; onDone: () => void }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const chapterId = finding.manuscript?.chapter_id ?? '';
  const put = async () => {
    setBusy(true);
    try {
      const { result } = await api.dawRestoreRetake(chapterId, finding.id);
      if (!result.ok) return void overlay.toast(result.refused ?? result.message, { tone: 'error' });
      overlay.toast(result.message);
      onDone();
    } catch (e) {
      overlay.toast(apiErrorMessage(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span>The new read is in the old read’s place. The old read is on the Cuts track.</span>
      <Button variant="secondary" size="sm" disabled={disabled || busy} onClick={() => void put()}>
        Put the old read back
      </Button>
    </p>
  );
}
