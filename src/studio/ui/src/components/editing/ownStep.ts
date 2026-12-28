import { useLocation, useNavigationType } from 'react-router-dom';

/** The router state Editing's own step or choice goes to its address with. */
export const OWN_STEP = { editingStep: true };

/**
 * Whether the address on screen is one the page sent itself to. Such an address can arrive after the next key press, so it must not take the narrator
 * back (#4704). A Back or Forward to it is the narrator's own move, not the page's.
 */
export function useOwnStepAddress(): boolean {
  const location = useLocation();
  const type = useNavigationType();
  return type !== 'POP' && (location.state as typeof OWN_STEP | null)?.editingStep === true;
}
