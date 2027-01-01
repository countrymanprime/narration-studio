import { askWhenNotTyping } from '../components/layout/typingRested';
import { overlay } from '../overlay/overlayService';
import { leaveQuestionOpen } from '../studio/drafts/unsavedDrafts';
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
/** One player: how to stop it, and whether it is sounding now. */
type Player = { stop: Stop; playing: () => boolean };
const players = new Set<Player>();
/** The toast topics a play's notices take, so "stopped playing" never stands beside "Played in the app instead.". */
const noticeTopics = new Set<string>();

export const recordingDaw = (): string | null => recording;

export function registerAppAudio(stop: Stop, playing: () => boolean): () => void {
  const player = { stop, playing };
  players.add(player);
  return () => void players.delete(player);
}

/** Whether any of the app's players is sounding (or about to): nothing the narrator did not ask for takes the keyboard then (#4056). */
export const appAudioPlaying = (): boolean => [...players].some((player) => player.playing());

export function registerPlayNotice(topic: string): () => void {
  noticeTopics.add(topic);
  return () => void noticeTopics.delete(topic);
}

/** The question about a play that did not start, one to a topic. */
const questions = new Map<string, AbortController>();

/** Takes a play's notice away, and its question: a newer play, another page or a recording DAW has made both untrue. */
export function withdrawPlayNotice(topic: string): void {
  overlay.dismissTopic(topic);
  withdrawQuestion(topic);
}

function withdrawQuestion(topic: string): void {
  questions.get(topic)?.abort();
  questions.delete(topic);
}

/**
 * Nothing played: the narrator is asked, **Retry** or **Cancel** (#5046, never a fix behind a toast). It is not tried again by itself: a DAW that was only
 * slow may still start, and a second press would play it twice.
 */
export function askToPlayAgain(topic: string, why: string, retry: () => void): void {
  withdrawPlayNotice(topic);
  const withdrawn = new AbortController();
  questions.set(topic, withdrawn);
  const spec = { title: 'It did not play', body: why, confirmLabel: 'Retry', armAfterMs: 500, ignoreEnterAfterMs: 500 };
  // Not over typing: the note being written would lose its letters to the dialog.
  askWhenNotTyping(() => {
    // One question at a time: over the leave question it is only said, as a failed save is.
    if (leaveQuestionOpen()) return overlay.toast(why, { tone: 'error', topic });
    void overlay.confirm(spec, withdrawn.signal).then((again) => {
      if (again) retry();
    });
  }, withdrawn.signal);
}

/** The DAW records (its name) or does not (null). The start of a recording stops whatever the app plays and says why, once. */
export function setDawRecording(name: string | null): void {
  const started = name !== null && recording === null;
  // Over: no message saying the DAW records may stand while the app plays again, whichever page or topic it is on.
  if (name === null && recording !== null) {
    const over = [recordingSentence(recording), stoppedForRecordingSentence(recording)];
    for (const toast of overlay.getSnapshot().toasts) if (over.includes(toast.text)) overlay.dismissToast(toast.id);
  }
  recording = name;
  if (!started) return;
  // A Retry cannot play into a take, whether or not anything was sounding.
  for (const topic of [...questions.keys()]) withdrawQuestion(topic);
  let stopped = false;
  // Every player is asked, whatever another answered.
  for (const { stop } of [...players]) stopped = stop() || stopped;
  if (!stopped) return;
  for (const topic of noticeTopics) withdrawPlayNotice(topic);
  overlay.toast(stoppedForRecordingSentence(name), { tone: 'error', topic: STOPPED_TOPIC });
}

/** Takes "the app stopped playing" away: a page's own notice that nothing plays is about to say the newer word on the same recording. */
export function withdrawStoppedNotice(): void {
  overlay.dismissTopic(STOPPED_TOPIC);
}

/** Says a press played nothing because the DAW records: a play button's and a play key's one sentence. It takes the topic "stopped playing" has, so one stands. */
export function sayNothingPlays(): void {
  // An earlier press's "nothing plays" (with its Retry) goes, so the one recording is said once.
  for (const topic of noticeTopics) withdrawPlayNotice(topic);
  overlay.toast(recordingSentence(recording ?? 'the DAW'), { tone: 'error', topic: STOPPED_TOPIC });
}

/** For a player `playThrough` does not front: true, having said why, when the DAW records and so nothing may start. */
export function refusedForRecording(): boolean {
  if (recording === null) return false;
  sayNothingPlays();
  return true;
}
