import { useBrowserSetting } from '../../../browserSettings';
import { playTakeTone, readStoredTakeTone, writeStoredTakeTone } from '../../booth/takeTone';
import { OnOffSwitch } from '../row/OnOffSwitch';

/** Start tone: a short beep before a Booth take starts, kept by this browser window. Turning it on plays it once, so it can be heard. */
export function TakeToneRowBody() {
  const [on, setOn] = useBrowserSetting(readStoredTakeTone);
  const choose = (value: boolean) => {
    writeStoredTakeTone(value);
    setOn(value);
    if (value) void playTakeTone();
  };
  return <OnOffSwitch name="Start tone" checked={on} onChange={choose} />;
}
