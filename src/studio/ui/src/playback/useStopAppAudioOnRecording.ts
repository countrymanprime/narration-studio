import { useEffect } from 'react';
import { useDawState } from '../daw/useDawSession';
import { useIsRecording } from '../daw/useIsRecording';
import { dawNameOf } from '../components/engine/ShowInDaw';
import { setDawRecording } from './appAudio';

/** Mounted once, by the app: tells the app's players when the DAW records, on every page. */
export function useStopAppAudioOnRecording(): void {
  const recording = useIsRecording();
  const name = dawNameOf(useDawState((state) => state.caps));
  useEffect(() => setDawRecording(recording ? name : null), [recording, name]);
  useEffect(() => () => setDawRecording(null), []);
}
