import { Switch } from '../../primitives/Switch';

/** A Settings on/off: a switch with On or Off beside it. `showName` also draws the name, where no row label names the switch. */
export function OnOffSwitch({
  name,
  showName,
  checked,
  disabled,
  onChange,
}: {
  name: string;
  showName?: boolean;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Switch checked={checked} disabled={disabled} onChange={onChange}>
      <span className={showName ? undefined : 'sr-only'}>{showName ? name : `${name}: `}</span>
      <span aria-hidden="true" className={showName ? 'ml-2 text-[var(--text-muted)]' : undefined}>
        {checked ? 'On' : 'Off'}
      </span>
    </Switch>
  );
}
