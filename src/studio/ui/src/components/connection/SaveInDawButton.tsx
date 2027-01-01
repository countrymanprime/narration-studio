import { useEffect, useRef } from 'react';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { canSaveFromApp, useSaveInDaw } from '../editing/page/useSaveInDaw';
import { keepFocusOnRemoval } from '../layout/keepFocusOnRemoval';
import { Button } from '../primitives/Button';

/** Whether the DAW can save its project from the app: undefined until it has said. */
export function useCanSaveFromApp(): boolean | undefined {
  const { caps } = useDawCapabilities();
  return caps ? canSaveFromApp(caps) : undefined;
}

/**
 * **Save in <DAW>** beside a sentence about an unsaved or out-of-date project, so the narrator is not sent to the DAW for it (#5053); nothing
 * for a DAW that cannot save from the app. `onSaved` runs only after this button's own press: a save made another way (Ctrl+S) does not run it,
 * and a refused save ends the press. `then` names what it goes on to do ("and check again").
 */
export function SaveInDawButton({ then, starts, onSaved }: { then?: string; starts?: boolean; onSaved?: () => void }) {
  const { caps } = useDawCapabilities();
  const pressed = useRef(false);
  const save = useSaveInDaw(() => {
    if (!pressed.current) return;
    pressed.current = false;
    onSaved?.();
  });
  useEffect(() => {
    if (!save.saving) pressed.current = false;
  }, [save.saving]);
  if (!caps || !canSaveFromApp(caps)) return null;
  return (
    <Button
      // The button often goes with what it was saved for, so the keyboard stays where it is.
      ref={keepFocusOnRemoval}
      data-starts={starts ? true : undefined}
      variant="secondary"
      size="sm"
      pending={save.saving}
      onClick={() => {
        pressed.current = true;
        save.onSave();
      }}
    >
      {then ? `Save in ${caps.daw} ${then}` : `Save in ${caps.daw}`}
    </Button>
  );
}
