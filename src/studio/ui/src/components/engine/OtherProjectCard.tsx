import { useEffect } from 'react';
import { OPEN_BOOK_LABEL, useOpenLinkedProject } from '../connection/useOpenLinkedProject';
import { CheckLine } from '../layout/CheckLine';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { IconButton } from '../primitives/IconButton';
import { InsetCard } from '../primitives/InsetCard';
import { overlay } from '../../overlay/overlayService';
import type { EngineLinkState } from './EnginePanel';

/**
 * REAPER has another project open than the one linked here. A problem, so a callout with its ways out beside it, not coloured body text
 * (R3EN2-4, ENX-25): open this book's project where the DAW can (#5053), link the open one, or look again. The same pair, in the same order,
 * as the Booth's dialog.
 */
export function OtherProjectCard({ link }: { link: EngineLinkState }) {
  const book = useOpenLinkedProject();
  const reason = book.failed?.reason;
  useEffect(() => {
    if (reason) overlay.toast(reason, { tone: 'error' });
  }, [reason]);
  const openBook = async () => {
    const result = await book.open();
    if (!result) return;
    overlay.toast(result.message);
    link.onCheckAgain();
  };
  return (
    <InsetCard tone="warn" fill className="space-y-2">
      <p role="status" className="flex items-start gap-2" style={{ color: 'var(--warn-text)' }}>
        <span className="mt-[0.2rem] flex-none">
          <Icon name="problem" />
        </span>
        <span>
          {book.available
            ? "REAPER has a different project open than this book's. Open this book's project, or link the open one."
            : 'REAPER has a different project open than the one linked here. Link the open project, or switch REAPER to the linked file.'}
        </span>
      </p>
      {book.asking && <p role="status">REAPER is asking something about this project. Answer it there; this closes by itself when the project is open.</p>}
      <CheckLine waiting="Waiting for REAPER to open the linked project" unknown="REAPER has the linked project open" checkedAt={link.checkedAt} />
      <div className="flex flex-wrap gap-2">
        {book.available && book.failed?.next !== 'find-file' && (
          <Button pending={book.busy} onClick={() => void openBook()}>
            {book.failed?.next === 'retry' ? 'Retry' : OPEN_BOOK_LABEL}
          </Button>
        )}
        <IconButton
          action="linkFile"
          label={book.failed?.next === 'find-file' ? 'Find the file…' : 'Link the open project'}
          pending={link.linkingDawFile}
          onClick={link.onLinkDawFile}
        />
        <IconButton action="checkAgain" onClick={link.onCheckAgain} />
      </div>
    </InsetCard>
  );
}
