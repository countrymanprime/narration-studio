import { OPEN_BOOK_LABEL, stillOpening, type OpenLinkedProject } from '../connection/useOpenLinkedProject';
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
 * as the Booth's dialog. Why a press opened nothing stands where the notice's own sentence was, so the buttons stay where they are.
 */
export function OtherProjectCard({ link, book }: { link: EngineLinkState; book: OpenLinkedProject }) {
  const openBook = async () => {
    const result = await book.open();
    if (!result) return;
    overlay.toast(result.message);
    link.onCheckAgain();
  };
  const findFile = book.failed?.next === 'find-file';
  const usual = book.available
    ? "REAPER has a different project open than this book's. Open this book's project, or link the open one."
    : 'REAPER has a different project open than the one linked here. Link the open project to record and edit against it.';
  return (
    <InsetCard tone="warn" fill className="space-y-2">
      <p role="status" className="flex min-h-12 items-start gap-2" style={{ color: 'var(--warn-text)' }}>
        <span className="mt-[0.2rem] flex-none">
          <Icon name="problem" />
        </span>
        <span>{book.failed?.reason ?? (book.asking ? stillOpening('REAPER') : usual)}</span>
      </p>
      <CheckLine waiting="Waiting for REAPER to open the linked project" unknown="REAPER has the linked project open" checkedAt={link.checkedAt} />
      <div className="flex flex-wrap gap-2">
        {/* One button whatever it is called, so the keyboard stays on it. */}
        {(book.available || findFile) && (
          <Button
            pending={findFile ? link.linkingDawFile : book.busy}
            // Taken and not confirmed: off with its reason and still focusable, as in the dialog. Always given, so the element stays.
            disabledReason={book.failed?.next === 'wait' ? book.failed.reason : ''}
            onClick={
              findFile
                ? () => {
                    // Picking forgets the old answer, so Open this book's project is offered for the file found.
                    book.clear();
                    link.onLinkDawFile();
                  }
                : book.failed?.next === 'wait'
                  ? undefined
                  : () => void openBook()
            }
            data-open-book-main=""
          >
            {findFile ? 'Find the file…' : book.failed?.next === 'retry' ? 'Retry' : OPEN_BOOK_LABEL}
          </Button>
        )}
        {!findFile && <IconButton action="linkFile" label="Link the open project" pending={link.linkingDawFile} onClick={link.onLinkDawFile} />}
        <IconButton
          action="checkAgain"
          onClick={() => {
            book.clear();
            link.onCheckAgain();
          }}
        />
      </div>
    </InsetCard>
  );
}
