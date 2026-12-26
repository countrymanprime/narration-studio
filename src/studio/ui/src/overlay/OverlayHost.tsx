import { useEffect, useState, useSyncExternalStore } from 'react';
import { ConfirmDialog } from '../components/primitives/ConfirmDialog';
import { Dialog } from '../components/primitives/Dialog';
import { KeyHint } from '../components/primitives/KeyHint';
import { SlideOver } from '../components/primitives/SlideOver';
import { ToastRegion } from '../components/primitives/Toast';
import { overlay, type DialogEntry, type OverlayService } from './overlayService';

// A question that asks `armAfterMs` takes no confirm press until that long after it appears (see `ConfirmSpec.armAfterMs`).
function useArmed(armAfterMs: number | undefined): boolean {
  const [armed, setArmed] = useState(!armAfterMs);
  useEffect(() => {
    if (!armAfterMs) return;
    const timer = setTimeout(() => setArmed(true), armAfterMs);
    return () => clearTimeout(timer);
  }, [armAfterMs]);
  return armed;
}

function Layer({ entry }: { entry: DialogEntry }) {
  const armed = useArmed(entry.kind === 'confirm' ? entry.spec.armAfterMs : undefined);
  // `ignoreEnterAfterMs`: no Enter or Space for that long after the question appears, so the second press of a double Enter on the row that raised it cannot
  // answer it unread (#3349). A click and Escape are not held back.
  const enterArmed = useArmed(entry.kind === 'confirm' ? entry.spec.ignoreEnterAfterMs : undefined);
  const pressArmed = useArmed(entry.kind === 'confirm' ? entry.spec.holdPressesMs : undefined);
  if (entry.kind === 'confirm') {
    const { title, body, confirmLabel, confirmVariant, cancelLabel, safeDefault, stopsTake, keyHint, returnFocus, focusQuestion, reserve } = entry.spec;
    return (
      <ConfirmDialog
        title={title}
        body={
          reserve ? (
            // Both in one grid cell: the unseen words keep the height, so the buttons stay where the narrator's hand is.
            <span className="grid">
              <span className="[grid-area:1/1]">{body}</span>
              <span aria-hidden="true" className="invisible [grid-area:1/1]">
                {reserve.body}
              </span>
            </span>
          ) : keyHint ? (
            <>
              {body}
              <span className="sr-only"> {keyHint.spoken}</span>
            </>
          ) : (
            body
          )
        }
        confirmLabel={confirmLabel}
        confirmVariant={confirmVariant}
        cancelLabel={cancelLabel}
        focusCancel={safeDefault && !stopsTake && !focusQuestion}
        takeKey={stopsTake ? 'act' : undefined}
        cancelKey={stopsTake ? 'Esc' : undefined}
        stayOnBody={safeDefault}
        returnFocus={returnFocus}
        holdEnter={!enterArmed || !pressArmed}
        holdClicks={!pressArmed}
        confirm={() => {
          if (armed) entry.answer(true);
        }}
        cancel={() => entry.answer(false)}
      >
        {keyHint ? (
          <div aria-hidden="true">
            <KeyHint keys={keyHint.keys} also={keyHint.also} action={keyHint.action} />
          </div>
        ) : reserve?.keyHint ? (
          <div aria-hidden="true" className="invisible">
            <KeyHint keys={reserve.keyHint.keys} also={reserve.keyHint.also} action={reserve.keyHint.action} />
          </div>
        ) : null}
      </ConfirmDialog>
    );
  }
  const content = entry.spec.render({ close: entry.close });
  if (entry.spec.kind === 'slideOver')
    return (
      <SlideOver open title={entry.spec.title} returnFocus={entry.spec.returnFocus} onClose={entry.close}>
        {content}
      </SlideOver>
    );
  const { title, headerless, size, dismissOnOutsidePress, returnFocus, beforeClose, backStays } = entry.spec;
  return (
    <Dialog
      title={title}
      headerless={headerless}
      size={size}
      dismissOnOutsidePress={dismissOnOutsidePress}
      backStays={backStays}
      returnFocus={returnFocus}
      onClose={beforeClose ? () => void Promise.resolve(beforeClose()).then((closes) => closes && entry.close()) : entry.close}
      actions={null}
    >
      {content}
    </Dialog>
  );
}

/**
 * Draws what the service holds in the existing primitives. Mount it once, at the root. The live region for `announce` is rendered here
 * with `aria-live`, outside any dialog, so Base UI keeps it audible while a modal hides the rest of the page.
 */
export function OverlayHost({ service = overlay }: { service?: OverlayService }) {
  const { dialogs, toasts, announcement } = useSyncExternalStore(service.subscribe, service.getSnapshot);
  return (
    <>
      {dialogs.map((entry) => (
        <Layer key={entry.id} entry={entry} />
      ))}
      <ToastRegion messages={toasts} dismiss={service.dismissToast} onShown={service.markShown} />
      <div data-overlay-announcer role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
