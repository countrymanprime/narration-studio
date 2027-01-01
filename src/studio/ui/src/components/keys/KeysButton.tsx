import { Button } from '../primitives/Button';
import { KeyCap } from '../primitives/KeyCap';
import type { KeysShown } from '../../input/useKeysShown';

/** The one control in the key strip's old place (#5144): a toggle that keeps the keys shown; holding Alt shows them without it. */
export function KeysButton({ shown, onToggle, ariaKeys }: { shown: KeysShown; onToggle: () => void; ariaKeys?: string }) {
  return (
    <Button variant="secondary" size="sm" data-keys-button="" aria-pressed={shown === 'kept'} aria-keyshortcuts={ariaKeys} onClick={onToggle}>
      Keys
      <span aria-hidden="true" className="normal-case">
        <KeyCap k="Alt" />
      </span>
    </Button>
  );
}
