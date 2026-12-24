import { Icon } from '../../primitives/Icon';
import { ignoreKeyRepeat } from '../../primitives/keyRepeat';
import { SplitMain } from '../../primitives/SplitButton';
import type { RecordControlState } from './useRecordControl';

/**
 * The Booth footer's Record / Stop button (the mock's `brec`), the main part of the footer's split button. The label is "Record" and "Stop" in every setup; which DAW records
 * is the setup chip's to say. While Record cannot start it looks off (`aria-disabled`) and is described by the reason, which the footer
 * draws as `#brec-why` beside it, but it stays pressable: the press opens the dialog that fixes the reason, or says it with an action.
 */
export function RecordControl({
  control,
  cold,
  describedBy = 'brec-why',
  keyShortcuts,
  takeKeys,
}: {
  control: Pick<RecordControlState, 'recording' | 'disabled' | 'reason'> & {
    /** Just stopped: Record looks resting for a moment, since a press of it is ignored (the second click of a double click, #3633). */
    resting?: boolean;
    toggle: () => Promise<unknown>;
    /** A press is starting a take (the lookup of a chosen start, the checks, the start tone, the DAW command): Record shows it at once. */
    pending?: boolean;
  };
  /** The side menu picked Cold read: the button reads it and starts one (`on` while it listens: Stop); Record's own reasons do not apply. */
  cold?: { mode: boolean; on: boolean };
  describedBy?: string;
  /** The take keys, for `aria-keyshortcuts` (`ariaKeyShortcuts` over the narrator's keymap): a screen reader announces them with the button. */
  keyShortcuts?: string;
  /** The take keys as caps (`takeKeyChords`), named on the tooltip as the footer names them. */
  takeKeys?: string[][];
}) {
  const { recording, toggle } = control;
  const coldMode = Boolean(cold?.mode) && !recording;
  // A cold read needs a microphone, not a recorder: Record's reasons leave it alone.
  const disabled = coldMode ? false : control.disabled;
  const reason = coldMode ? undefined : control.reason;
  const stop = recording || (coldMode && cold?.on);
  // Only a start is pending; a Stop (the take is running) is never dimmed.
  const pending = Boolean(control.pending) && !recording && !coldMode;
  // The take keys on the button's tooltip: a window too short for the footer's hints still shows them where the narrator looks for Record.
  const keysText = takeKeys && takeKeys.length > 0 ? ` (${takeKeys.map((chord) => chord.join('+')).join(' or ')})` : '';
  const keyTip = keysText ? `${stop ? 'Stop' : 'Record'}${keysText}` : undefined;
  const resting = Boolean(control.resting) && !recording && !pending;
  return (
    // `SplitMain` is as wide as "Record" in both states, so the timer beside it does not move when it becomes Stop (alignment audit XBO-25).
    <SplitMain
      id="brec"
      tone={coldMode ? 'cold' : 'primary'}
      hint={coldMode ? (stop ? `Stop the cold read${keysText}` : `Start a cold read${keysText}. Nothing is recorded.`) : keyTip}
      pending={pending}
      // Busy but pressable (#4355): a click does what the take key does while a take is starting, and the name says so.
      pressableWhilePending
      {...(pending ? { 'aria-label': 'Record, starting. Press to call it off' } : {})}
      {...((disabled || resting) && !pending ? { 'aria-disabled': true } : {})}
      aria-describedby={reason ? describedBy : undefined}
      aria-keyshortcuts={keyShortcuts}
      onClick={() => void toggle()}
      // A held Enter repeats its keydown and the button turns each into a click: Record and Stop act once however long the key is held (#3633).
      onKeyDown={ignoreKeyRepeat}
    >
      {pending ? null : <Icon name={stop ? 'stop' : coldMode ? 'microphone' : 'record'} />}
      {stop ? 'Stop' : coldMode ? 'Cold read' : 'Record'}
    </SplitMain>
  );
}
