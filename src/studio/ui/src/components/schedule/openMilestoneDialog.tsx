import { overlay } from '../../overlay/overlayService';
import type { ExitGuard } from '../../studio/drafts/exitGuard';
import { MilestoneDialog, type MilestoneDialogProps } from './MilestoneDialog';

/** Opens the milestone dialog through the overlay service, which owns its focus, stacking and Escape. A save that succeeds closes it. */
export function openMilestoneDialog({ onSave, ...props }: Omit<MilestoneDialogProps, 'onCancel' | 'exitGuard'>): () => void {
  const exit: ExitGuard = { current: null };
  return overlay.open({
    kind: 'dialog',
    dismissOnOutsidePress: false,
    beforeClose: () => exit.current?.() ?? true,
    title: props.existing ? 'Edit milestone' : 'Add milestone',
    render: ({ close }) => (
      <MilestoneDialog
        {...props}
        onSave={async (draft) => {
          const problem = await onSave(draft);
          if (!problem) close();
          return problem;
        }}
        onCancel={close}
        exitGuard={exit}
      />
    ),
  });
}
