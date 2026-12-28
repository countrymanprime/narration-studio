import { overlay } from '../../overlay/overlayService';

/**
 * The question an editor puts when Escape (or any other way out that is not a button saying it discards) would throw away text typed in it (#3400, decided by the
 * coordinator under the owner's D1: text is dropped only by an action whose own label says so, and an exit asks). `what` completes "Discard ...?".
 */
export const confirmDiscard = (what: string, until?: AbortSignal): Promise<boolean> => {
  // One question at a time: a burst of Escape while it is open asks nothing more, and every caller gets the one answer (#3457, qa-breaker round 2).
  if (open) return open;
  const spec = {
    title: `Discard ${what}?`,
    body: 'What you entered is not saved yet and goes with it.',
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    confirmVariant: 'danger',
    // Enter on the open question stays: the focus and its ring are on Keep editing, not on the dialog body (#3457 ux).
    safeDefault: true,
  } as const;
  // `until` closes the question unanswered (as Keep editing) when what it asks about stopped being true.
  const asked = (until ? overlay.confirm(spec, until) : overlay.confirm(spec)).finally(() => {
    if (open === asked) open = null;
  });
  open = asked;
  return asked;
};
let open: Promise<boolean> | null = null;
