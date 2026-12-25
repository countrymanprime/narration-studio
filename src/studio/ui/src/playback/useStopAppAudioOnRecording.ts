import { useEffect, useLayoutEffect } from 'react';
import { useDawState } from '../daw/useDawSession';
import { useIsRecording } from '../daw/useIsRecording';
import { dawNameOf } from '../components/engine/ShowInDaw';
import { setDawRecording } from './appAudio';

/** Mounted once, by the app: tells the app's players when the DAW records, on every page. */
export function useStopAppAudioOnRecording(): void {
  const recording = useIsRecording();
  const name = dawNameOf(useDawState((state) => state.caps));
  // A layout effect runs before every page's own effects: a page that stops its audio on a recording by itself (a voice sample) would otherwise stop it
  // first, and the player would answer that nothing was sounding, so nothing would be said.
  useLayoutEffect(() => setDawRecording(recording ? name : null), [recording, name]);
  useEffect(() => () => setDawRecording(null), []);
}
