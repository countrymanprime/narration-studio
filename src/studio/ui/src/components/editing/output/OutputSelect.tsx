import { Select } from '../../primitives/Select';
import { outputChoices } from '../../voicesamples/audioOutputs';
import type { DeviceListing } from './useOutputDevices';

/**
 * The one picker of an output of this computer (Editing's Output popover, Settings > Editing playback and Voice sample output): the system
 * default, the named outputs, and a saved output that is not connected, kept chosen and said so. The caller reads the list with its page
 * (`useOutputDevices`), so nothing moves when a popover opens; until the first answer the saved name stands, and the picker is off.
 */
export function OutputSelect({
  listing,
  label,
  id,
  value,
  onChange,
  disabled,
  className,
  fullWidth,
}: {
  listing: DeviceListing;
  label: string;
  id?: string;
  /** The saved output's name, '' for the system default. */
  value: string;
  onChange: (output: string) => void;
  disabled?: boolean;
  className?: string;
  fullWidth?: boolean;
}) {
  const loading = listing.phase === 'loading';
  const { options } = outputChoices(listing.phase === 'ready' ? listing : undefined, value);
  const note = listing.phase === 'ready' && listing.status === 'unavailable' ? listing.message : '';
  return (
    <>
      <Select
        label={label}
        id={id}
        className={className}
        fullWidth={fullWidth}
        value={value}
        options={loading && value !== '' ? [...options, { value, label: value }] : options}
        disabled={disabled || loading}
        onChange={onChange}
      />
      {note && <p className="m-0 text-xs text-[var(--text-muted)]">{note}</p>}
    </>
  );
}
