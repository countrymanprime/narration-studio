import { overlay } from '../overlay/overlayService';
import { capitalised } from '../studio/dawNames';

// The app's own audio and a recording DAW (#4477): nothing the app plays may end up in the take. Every player registers how to stop itself,
// one watcher (`useStopAppAudioOnRecording`) tells this module when the DAW records, and nothing starts while it does. A stop here is only ever
// of the app's audio: a DAW that records is never sent one.

/** What a DAW that is recording says in place of a play: the one sentence every page shows for it. */
export const recordingSentence = (name: string): string => `${capitalised(name)} is recording, so nothing plays. Stop recording first.`;
/** The same, for a play that had already started. */
export const stoppedForRecordingSentence = (name: string): string => `${capitalised(name)} is recording, so the app stopped playing. Stop recording first.`;

const STOPPED_TOPIC = 'recording-stopped-audio';
/** The recording DAW's name, or null while none records. */
let recording: string | null = null;
/** Stops one player's audio and answers whether it was sounding. */
type Stop = () => boolean;
const players = new Set<Stop>();
/** The toast topics a play's notices take, so "stopped playing" never stands beside "Played in the app instead.". */
const noticeTopics = new Set<string>();

export const recordingDaw = (): string | null => recording;

export function registerAppAudio(stop: Stop): () => void {
  players.add(stop);
  return () => void players.delete(stop);
}

export function registerPlayNotice(topic: string): () => void {
  noticeTopics.add(topic);
  return () => void noticeTopics.delete(topic);
}

/** The DAW records (its name) or does not (null). The start of a recording stops whatever the app plays and says why, once. */
export function setDawRecording(name: string | null): void {
  const started = name !== null && recording === null;
  recording = name;
  if (!started) return;
  let stopped = false;
  // Every player is asked, whatever another answered.
  for (const stop of [...players]) stopped = stop() || stopped;
  if (!stopped) return;
  for (const topic of noticeTopics) overlay.dismissTopic(topic);
  overlay.toast(stoppedForRecordingSentence(name), { tone: 'error', topic: STOPPED_TOPIC });
}

/** For a player `playThrough` does not front: true, having said why, when the DAW records and so nothing may start. */
export function refusedForRecording(): boolean {
  if (recording === null) return false;
  overlay.toast(recordingSentence(recording), { tone: 'error', topic: STOPPED_TOPIC });
  return true;
}
