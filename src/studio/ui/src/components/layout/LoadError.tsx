import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { askFocus, type AskedFocus } from '../../hooks/focusIsLost';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotate } from '@fortawesome/free-solid-svg-icons';
import { Button } from '../primitives/Button';
import { keepFocusOnRemoval } from './keepFocusOnRemoval';
import { Disclosure } from '../primitives/Disclosure';
import { IconButton } from '../primitives/IconButton';
import { Heading } from '../primitives/Heading';
import { Panel } from '../primitives/Panel';
import { ARRIVE_CLASSES } from '../primitives/changeHighlight';
import { useOverlay } from '../../overlay/OverlayProvider';

/**
 * Retry swaps the error for the page's skeleton, so the button that was pressed unmounts and focus would fall to the document body, losing
 * the keyboard and screen-reader place. The page's `<main>` (the shell's focusable landmark) keeps it while the page reads. A read that works
 * leaves it there, as after any arrival; one that fails draws this panel again, and its Retry takes the keyboard back (#4963) unless the
 * narrator has moved on. A page that keeps the panel while it reads passes `busy` instead, and the button keeps the focus throughout.
 */
let retried: { of: string; ask: AskedFocus } | undefined;

function takeBack(of: string) {
  return (button: HTMLButtonElement | null) => {
    if (!button || retried?.of !== of) return;
    const { ask } = retried;
    // After the commit that draws the panel, so the button is in the page.
    queueMicrotask(() => {
      if (!ask.give(() => button)) return;
      ask.cancel();
      if (retried?.ask === ask) retried = undefined;
    });
  };
}

// The pages whose loaded title is `Heading size="hero"` (Heading: only Production draws it).
const HERO_TITLES: ReadonlySet<string> = new Set(['Production']);

/** A way off a failed page, for a page with no navigation around it (the Booth fills the window): its label and what it does. */
export type LoadErrorExit = { label: string; onClick: () => void };

/**
 * The panel of a failed read: the sentence as an alert and Retry. A page puts it under its own title (`LoadError`); a tab or section
 * inside a page that already has one uses it alone. It takes away an error toast that says the same sentence.
 */
export function LoadErrorPanel({
  message,
  details,
  retry,
  exit,
  title = 'This page could not be loaded',
  framed = true,
  busy,
  of = '',
}: {
  message: string;
  details?: string;
  retry: () => void;
  exit?: LoadErrorExit;
  /** Which part this is, where one page draws several panels with one title (a chapter of the Script). */
  of?: string;
  /** When only a part of the page failed, what that part is. */
  title?: string;
  /** False inside a card that already draws a border, so two borders do not stand edge to edge. */
  framed?: boolean;
  /** Given, the panel stays while Retry reads (true) instead of giving way to a skeleton, and the button keeps the focus (`useBusyUntilAnswered`). */
  busy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The panel says the sentence in place, so an error toast saying the same one (raised by the page the narrator came from, which read the
  // same data) goes, from the overlay service's queue: the sentence is not said twice (alignment audit R3PF-4).
  const overlay = useOverlay();
  useEffect(() => {
    for (const toast of overlay.getSnapshot().toasts) if (toast.tone === 'error' && toast.text === message) overlay.dismissToast(toast.id);
  }, [overlay, message]);
  const key = `${title}\u0000${of}`;
  const takeBackRef = useCallback((button: HTMLButtonElement | null) => takeBack(key)(button), [key]);
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest('main')?.focus({ preventScroll: true });
    retried?.ask.cancel();
    retry();
    // Asked after `retry`, which may itself give the keyboard somewhere (the Script's chapter heading): from there, a failure takes it back.
    retried = { of: key, ask: askFocus() };
  };
  return (
    <Panel title={title} className={framed ? ARRIVE_CLASSES : `${ARRIVE_CLASSES} border-0!`}>
      <p role="alert" className="text-sm [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
        {message}
      </p>
      {details && (
        // The technical text (failing paths and rules, never a payload value) is closed by default, so the card's body stays the one sentence.
        <Disclosure title="Details" open={open} onOpenChange={setOpen} className="mt-3" aside={<CopyDetails text={details} />}>
          <p className="mt-1 text-xs [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            {details}
          </p>
        </Disclosure>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" ref={busy === undefined ? takeBackRef : keepFocusOnRemoval} pending={busy} onClick={busy === undefined ? press : retry}>
          <FontAwesomeIcon icon={faRotate} />
          Retry
        </Button>
        {exit && (
          <Button variant="secondary" onClick={exit.onClick}>
            {exit.label}
          </Button>
        )}
      </div>
    </Panel>
  );
}

function CopyDetails({ text }: { text: string }) {
  const overlay = useOverlay();
  const copy = () => {
    // The text stays on screen once opened, so a narrator can still select it when the clipboard is unavailable.
    const failed = () => overlay.toast('The details could not be copied: select the text instead.', { tone: 'error' });
    try {
      if (!navigator.clipboard) return failed();
      void navigator.clipboard.writeText(text).then(() => overlay.toast('Copied.'), failed);
    } catch {
      failed();
    }
  };
  return <IconButton action="copy" label="Copy details" size="sm" onClick={copy} />;
}

/**
 * What a page shows when the data it loads on opening could not be read (failure class "page data"): the page keeps its
 * title, says what happened in plain words and offers Retry, and the navigation around it keeps working. The technical text is
 * in the host log.
 */
export function LoadError({
  title,
  what,
  message,
  details,
  retry,
  exit,
  busy,
}: {
  title: string;
  /** The panel's own title, when it can say what could not be read. */
  what?: string;
  message: string;
  details?: string;
  retry: () => void;
  exit?: LoadErrorExit;
  /** As `LoadErrorPanel`'s. */
  busy?: boolean;
}) {
  return (
    // At the page gutter like the loaded page, so the title does not jump between the loading, failed and loaded frames (alignment audit cause J),
    // and at the loaded page's size: Production's title is the hero one (XPR2-42).
    <div className="max-w-3xl space-y-4">
      <Heading title={title} size={HERO_TITLES.has(title) ? 'hero' : 'page'} />
      <LoadErrorPanel title={what} message={message} details={details} retry={retry} exit={exit} busy={busy} />
    </div>
  );
}
