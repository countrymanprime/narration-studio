import { faCircleNotch } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ReactNode } from 'react';

/** The spinner every pending control draws (`Button`, `IconButton`, `SplitMain`): one mark, still under reduced motion. */
export function PendingSpinner() {
  return <FontAwesomeIcon icon={faCircleNotch} className="motion-ok:animate-spin" aria-hidden="true" />;
}

/**
 * A pending button's inside, at the size it had before the press (#5192): the label keeps its room and its name but is not painted, and
 * the spinner stands in the middle of the button over it. The button itself must be the spinner's containing block (`PENDING_ANCHOR`).
 * The label's box is `contents`, so the button lays its children out as before: bare text takes the transparent colour, which forced
 * colours would otherwise repaint, and an element with a colour or fill of its own is made fully transparent.
 */
export function PendingLabel({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="pointer-events-none absolute inset-0 grid place-items-center">
        <PendingSpinner />
      </span>
      <span className="contents text-transparent [forced-color-adjust:none] *:opacity-0">{children}</span>
    </>
  );
}

// No specificity, so a button the caller has placed (`absolute`, `sticky`) stays where it is.
export const PENDING_ANCHOR = '[:where(&)]:relative';
