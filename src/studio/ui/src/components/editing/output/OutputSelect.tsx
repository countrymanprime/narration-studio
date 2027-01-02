import { Select } from '../../primitives/Select';
import { outputChoices } from '../../voicesamples/audioOutputs';
import { useOutputDevices } from './useOutputDevices';

/**
 * The one picker of an output of this computer (Editing's Output popover, Settings > Editing playback and Voice sample output): the system
 * default, the named outputs, and a saved output that is not connected, kept chosen and said so. It stays on while there is no list, so a
 * saved output can be cleared; it is off only while loading or when the caller says.
 */
export function OutputSelect({
  label,
  id,
  value,
  onChange,
  disabled,
  className,
  fullWidth,
}: {
  label: string;
  id?: string;
  /** The saved output's name, '' for the system default. */
  value: string;
  onChange: (output: string) => void;
  disabled?: boolean;
  className?: string;
  fullWidth?: boolean;
}) {
  const listing = useOutputDevices(value);
  const { options } = outputChoices(listing.phase === 'ready' ? listing : undefined, value);
  const note = listing.phase === 'loading' ? 'Listing outputs…' : listing.status === 'unavailable' ? listing.message : '';
  return (
    <>
      <Select
        label={label}
        id={id}
        className={className}
        fullWidth={fullWidth}
        value={value}
        options={options}
        disabled={disabled || listing.phase === 'loading'}
        onChange={onChange}
      />
      {note && <p className="m-0 text-xs text-[var(--text-muted)]">{note}</p>}
    </>
  );
}
