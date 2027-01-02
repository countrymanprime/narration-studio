import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Kbd } from './Kbd';
import { OVERDUE_LINE, OVERDUE_MS } from './overdue';
import { useSaidLate } from '../../hooks/useSaidLate';

// A third action (Discard & continue) needs both its label and its handler: a button without a name is unusable to a
// screen reader, so the type refuses one without the other.
type DangerAction = { danger?: undefined; dangerLabel?: undefined } | { danger: () => void; dangerLabel: string };

// A second, quieter way forward beside the confirm (the Story Bible asks to download a language model, and offers to build without one this
// once): the same rule, a label needs its handler.
type SecondaryAction = { secondary?: undefined; secondaryLabel?: undefined } | { secondary: () => void; secondaryLabel: string };

type ConfirmDialogProps = {
  title: string;
  // What the dialog asks. A string or richer content; it is the dialog's accessible description.
  body: ReactNode;
  confirmLabel: string;
  confirm: () => void;
  // 'danger' draws the confirm button red for an action that destroys data (D12: clear project data, remove a local
  // voice or model, delete an entry, merge and delete the source, replace and reset).
  confirmVariant?: 'primary' | 'danger';
  cancel: () => void;
  // The decline button's name when "Cancel" does not say what staying means ("Keep recording", the Booth's leave question).
  cancelLabel?: string;
  // false: Escape does not decline. For a confirm that has turned into a running download, where declining aborts the
  // download: the header button and Cancel stay as the deliberate ways out.
  escapeCancels?: boolean;
  // The confirmed action is running: the confirm button says so and ignores a press, and nothing else in the dialog can be pressed,
  // so the action cannot be confirmed twice or walked away from half done. The caller closes the dialog when the action ends.
  // With no answer after `OVERDUE_MS` the question can be left (#4913): Cancel reads Close, and it, the header's Close and Escape call `cancel`, which
  // must undo nothing then; the confirm stays busy. The request goes on, so the caller says its end whether or not the question is still up, and a late
  // answer closes only the question that asked (`useSameQuestion`).
  pending?: boolean;
  // Why the confirm cannot be pressed: another action of the same kind is still out, left there by a question that was closed (#4913). `pending` is
  // only for this question's own request, so that one never asked for does not open busy and then say it may still finish.
  blocked?: string;
  // The caller gives up on its own request within a limit and turns the buttons back on (Unsaved changes, after 15 s), so this question offers no way out of its own.
  endsItself?: boolean;
  // Focus opens on the decline button, not the message: for a question whose safe answer is to stay (Keep recording).
  focusCancel?: boolean;
  // See `Dialog`'s `takeKey`.
  takeKey?: 'close' | 'act';
  // The key that declines, drawn as a cap beside the decline button (the Booth's "Keep recording": `Esc`), for a question whose focused button is not the one its answer key presses.
  cancelKey?: string;
  // Closing leaves focus on <body> when that is where it was, rather than in the page's <main> (see `Dialog`).
  stayOnBody?: boolean;
  // Enter and Space are not taken (see `Dialog`'s `holdEnter`): for the first moments of a question a double press may have raised.
  holdEnter?: boolean;
  // No button takes a click (see `Dialog`'s `holdClicks`).
  holdClicks?: boolean;
  // Where focus goes on close when the button that opened the dialog is gone (the confirmed action removed it): see `Dialog`.
  returnFocus?: () => HTMLElement | null;
  children?: ReactNode;
} & DangerAction &
  SecondaryAction;

// Every confirm interrupts and needs an answer, so it is an alertdialog: Escape and Cancel decline, a press on the
// backdrop does nothing.
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  confirm,
  confirmVariant = 'primary',
  dangerLabel,
  danger,
  secondaryLabel,
  secondary,
  cancel,
  cancelLabel = 'Cancel',
  escapeCancels = true,
  pending = false,
  blocked,
  endsItself = false,
  focusCancel = false,
  takeKey,
  cancelKey,
  stayOnBody = false,
  holdEnter = false,
  holdClicks = false,
  returnFocus,
  children,
}: ConfirmDialogProps) {
  const overdue = useSaidLate(pending && !endsItself, title, OVERDUE_MS);
  const held = pending && !overdue;
  const declineButton = (
    <Button variant="secondary" disabled={held} onClick={cancel} autoFocus={focusCancel} data-stay-button>
      {overdue ? 'Close' : cancelLabel}
    </Button>
  );
  return (
    <Dialog
      title={title}
      variant="alert"
      dismissOnOutsidePress={false}
      onClose={held ? undefined : cancel}
      escapeCloses={overdue || (escapeCancels && !pending)}
      stayOnBody={stayOnBody}
      holdEnter={holdEnter}
      holdClicks={holdClicks}
      takeKey={takeKey}
      bodyLabel="Question"
      returnFocus={returnFocus}
      description={body}
      actions={
        <>
          {cancelKey ? (
            <span className="inline-flex items-center gap-2">
              {declineButton}
              <Kbd keys={[cancelKey]} />
            </span>
          ) : (
            declineButton
          )}
          <div className="flex gap-2 [@media(max-height:400px)]:gap-1">
            {danger && (
              <Button variant="danger-solid" disabled={pending} onClick={danger}>
                {dangerLabel}
              </Button>
            )}
            {secondary && (
              <Button variant="secondary" disabled={pending} onClick={secondary}>
                {secondaryLabel}
              </Button>
            )}
            {/* A confirm that destroys data is the filled red, heavier than Cancel's outline (alignment audit R4SB-4, R3SB1-14). */}
            <Button variant={confirmVariant === 'danger' ? 'danger-solid' : 'primary'} pending={pending} disabledReason={blocked} onClick={confirm}>
              {confirmLabel}
            </Button>
          </div>
        </>
      }
    >
      {children}
      {/* Always there, so that it is announced when the words arrive; it takes no room until then. */}
      <p
        role="status"
        data-nothing-said={overdue || blocked ? undefined : true}
        className={overdue || blocked ? 'mt-3 text-sm text-[var(--text-muted)]' : 'sr-only'}
      >
        {overdue ? OVERDUE_LINE : blocked}
      </p>
    </Dialog>
  );
}
