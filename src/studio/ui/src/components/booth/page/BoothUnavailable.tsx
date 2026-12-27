import { useCommand } from '../../../input/useCommand';
import { Button } from '../../primitives/Button';
import { LoadError } from '../../layout/LoadError';
import { CommandScope } from '../../../input/router';
import { BoothGutter, BoothMessage } from './BoothMessage';
import { CREDITS_LABEL } from '../readerModel';
import type { BoothUnavailable as Unavailable } from './useBoothData';

/**
 * What the Booth shows when the page asked for has nothing to read: credits whose template is missing or empty, credits that
 * could not be read (Retry stays until they are), or a chapter the book does not have. The Booth fills the window, so with nothing drawn there is no sidebar and no button: this says what is missing and how to go on. The
 * chapters button leaves for the chapter list, as Escape does, rather than reopening the Booth on a chapter.
 */
export function BoothUnavailable({
  why,
  onSetUpCredits,
  onChapters,
  onExit,
}: {
  why: Unavailable;
  onSetUpCredits: () => void;
  onChapters: () => void;
  onExit: () => void;
}) {
  useCommand('booth.exit', onExit);
  if (why.kind === 'credits-unread')
    return (
      <CommandScope kind="booth">
        <BoothGutter>
          <LoadError
            title="Booth"
            what="The credits could not be read"
            message={why.reason}
            retry={why.retry}
            busy={why.busy}
            exit={{ label: 'Back to the chapters', onClick: onChapters }}
          />
        </BoothGutter>
      </CommandScope>
    );
  const credits = why.kind === 'credits';
  return (
    <CommandScope kind="booth">
      <BoothMessage
        title={credits ? `The ${why.credits} credits are not set up` : 'That chapter is not in this book'}
        actions={
          <>
            {credits && <Button onClick={onSetUpCredits}>Set up credits in Settings</Button>}
            <Button variant={credits ? 'secondary' : 'primary'} onClick={onChapters}>
              Back to the chapters
            </Button>
          </>
        }
      >
        {credits
          ? `The Booth reads the ${CREDITS_LABEL[why.credits].toLowerCase()} from your credits template, and this project has none to read. Set it up in Settings, or go back to the chapters.`
          : 'The Booth reads the chapters of this book. Go back to the chapters to pick one.'}
      </BoothMessage>
    </CommandScope>
  );
}
