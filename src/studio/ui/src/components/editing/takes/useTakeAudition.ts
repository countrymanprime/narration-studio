import { useCallback, useEffect, useRef, useState } from 'react';
import { dawNameOf, PLAY_DEADLINE_MS } from '../../engine/ShowInDaw';
import { notAskedSentence } from '../../../studio/dawNames';
import { previewPlayOwner } from '../../../playback/dawPlayOwner';
import { stopAndSay, stopFailedToast } from '../../../playback/stopAndSay';
import type { DawCapabilities } from '../../../api/contracts/daw';
import { overlay } from '../../../overlay/overlayService';
import { useNewestPlay } from '../../../playback/useNewestPlay';
import { registerAppAudio } from '../../../playback/appAudio';
import { onPlayStart, startingPlay } from '../../../playback/onePlay';
import { retryAction } from '../../primitives/Toast';
import { clamp } from '../../../clamp';
import { usePort } from '../../../ports/usePort';
import type { OutputPrefs } from '../../engine/outputPrefs';
import { useRangePlayer } from '../../engine/useRangePlayer';
import { APP, playReadiness, playThrough, quietWhileRecording, type DawRead, type PlaybackProvider } from '../../../playback/providers';
import type { LinePassage, LineTake } from './types';

/** The Retry a take that did not play offers is one toast at a time; a newer play or leaving the page withdraws it. */
const TAKE_TOPIC = 'editing-take-retry';

/** Said when a take is no longer under its line: at once for its play, and for a Retry pressed after it left. */
const TAKE_GONE = "This take's line is not on the page any more.";

/** Said when the app's own player cannot play the take's file (#4079): a press is never silent. It names the take a comparison waits on. */
export const takeUnplayable = (label: string): string => `${label} couldn't be played. Check that its source file is still where the project expects it.`;

/** The longest stretch the DAW's preview plays (bridge.MaxPreviewSeconds); a longer take plays its first minute. */
const MAX_PREVIEW_SECONDS = 60;

export interface TakeAuditionOptions {
  caps: DawCapabilities | null;
  /** The page's read of the DAW's capabilities; a failed one is said and asked again. */
  read?: DawRead;
  mediaUrl: (sourceFile: string) => string;
  output?: OutputPrefs;
  /** The line a take belongs to, so the DAW is asked for it by the passage's tokens. */
  passageOf: (take: LineTake) => LinePassage | null;
  /** Stops the chapter's playback before a take plays. */
  stopChapter: () => void;
  /** Says something to the narrator; `retry`, given only when nothing played, plays the take again. */
  notify?: (text: string, retry?: () => void, failed?: boolean) => void;
}

export interface PlayedTake {
  seconds: number;
  of: number;
}

export interface TakeAudition {
  /** The take playing now, or null. */
  playingId: string | null;
  /** How far into the take that plays the playback is, and how much of it plays (the DAW previews a long take's first minute), in seconds;
   * null before the player or the DAW has said. */
  played: PlayedTake | null;
  /** The take whose play is being asked, or that was asked and played nothing, its file included (the notice offers Retry), or null; a comparison holds on it. */
  waitingId: string | null;
  /** How many times the narrator or something else stopped the takes (the script's Play, a press of the playing take): a comparison run ends on a change; a take ending by itself does not change it. */
  stops: number;
  /** Plays the take, or stops it when it is the one playing. */
  play: (take: LineTake) => void;
  stop: () => void;
}

/**
 * Hearing one take under a line, through the first provider that is ready (playback/providers.ts): the linked DAW's own preview when its
 * `file_preview` is usable (`DawClient.previewTake`, the host reading its file and range), else the app's range player on the take's own
 * file. A DAW that cannot preview now, or refuses, hands the take to the app with a notice saying why.
 */
export function useTakeAudition({
  caps,
  read,
  mediaUrl,
  output,
  passageOf,
  stopChapter,
  // One topic for every notice, so "stopped playing" replaces the "Played in the app instead." still up.
  notify = (text, retry, failed) =>
    overlay.toast(text, { topic: TAKE_TOPIC, ...(retry || failed ? { tone: 'error' } : {}), ...(retry ? { action: retryAction(retry) } : {}) }),
}: TakeAuditionOptions): TakeAudition {
  const daw = usePort('daw');
  // Where the take that plays is, in seconds from its start: from the app's player, or as the DAW streams it.
  const [played, setPlayed] = useState<PlayedTake | null>(null);
  const appTake = useRef({ start: 0, of: 0 });
  const player = useRangePlayer(mediaUrl, { pre: 0, post: 0 }, output, (time) => {
    const { start, of } = appTake.current;
    setPlayed({ seconds: clamp(time - start, 0, of), of });
  });
  const [playing, setPlaying] = useState<string | null>(null);
  const [inDaw, setInDaw] = useState(false);
  const [stops, setStops] = useState(0);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [askingId, setAskingId] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const asked = useRef(0);
  const newest = useNewestPlay(TAKE_TOPIC);
  /** The newest press, as `newest` counts it, for a Retry offered after it returned. */
  const pressed = useRef(0);
  const playAgain = useRef<(take: LineTake) => void>(() => {});
  const live = useRef({ caps, read, notify, passageOf, stopChapter });
  useEffect(() => {
    live.current = { caps, read, notify, passageOf, stopChapter };
  });

  const clearTimer = (): void => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };

  /** Stops the DAW's preview; a stop that fails says where to stop it (the one stop-and-say, `playback/stopAndSay.ts`). */
  const stopPreview = useCallback(
    (name: string): void => {
      void stopAndSay(name, stopFailedToast, () => daw.stopPreview().then((result) => (result.ok ? null : result.message)));
    },
    [daw],
  );

  // What the last render showed, so stop knows whether the DAW holds a preview of the app's.
  const shown = useRef({ playing, inDaw, sounding: player.isPlaying });
  shown.current = { playing, inDaw, sounding: player.isPlaying };

  const stop = useCallback(() => {
    asked.current += 1;
    clearTimer();
    // The preview is nobody's now; an older take's preview that landed meanwhile is stopped with it.
    previewPlayOwner.release();
    player.stop();
    // A failed stop leaves at most the rest of one preview playing in the DAW, which ends on its own.
    if (shown.current.playing !== null && shown.current.inDaw) stopPreview(dawNameOf(live.current.caps));
    // Asked twice before the page renders (the script's Play and `startingPlay`), the DAW is told once.
    shown.current = { ...shown.current, playing: null };
    setPlaying(null);
    setInDaw(false);
    setFailedId(null);
    setAskingId(null);
  }, [player, stopPreview]);

  /** `stop` for a caller outside the takes (the script's Play): it also counts, so a comparison run ends and does not start the next take over what stopped it. */
  const stopFromOutside = useCallback(() => {
    stop();
    setStops((n) => n + 1);
  }, [stop]);

  // The DAW says where its preview is, and when it ended by itself: the timer below is only for a DAW that says nothing (an older script).
  const previewToken = useRef(0);
  /** Whether this press's preview has said where it is: an "over" that comes first is an earlier preview's, still on its way. */
  const previewHeard = useRef(false);
  useEffect(
    () =>
      daw.subscribePreview?.((position) => {
        const now = shown.current;
        if (!now.inDaw || now.playing !== position.takeId) return;
        if (!position.over) {
          previewHeard.current = true;
          return setPlayed({ seconds: position.elapsed, of: position.length });
        }
        if (!previewHeard.current) return;
        clearTimer();
        previewPlayOwner.release(previewToken.current);
        setPlaying(null);
        setInDaw(false);
      }),
    [daw],
  );

  // Something else starting to play (a voice sample, the script, a Compare) takes the audio: the take stops, in the app or the DAW, and a
  // comparison run ends with it instead of playing over what started (playback/onePlay.ts).
  useEffect(() => onPlayStart(stopFromOutside), [stopFromOutside]);

  // The recording stops the take (the range player), and ends a comparison run with it.
  useEffect(
    () =>
      registerAppAudio(
        () => {
          if (shown.current.playing === null || shown.current.inDaw) return false;
          stopFromOutside();
          return true;
        },
        () => shown.current.playing !== null && !shown.current.inDaw && shown.current.sounding,
      ),
    [stopFromOutside],
  );

  /** A Retry's press: the take as it is now (one trimmed or deleted since is not played from its old range), only while `ask` is the newest. */
  const retry = useCallback(
    (take: LineTake, ask: number) => {
      const current = live.current.passageOf(take)?.takes.find((x) => x.id === take.id);
      if (!newest.current(ask)) return;
      if (current) playAgain.current(current);
      else live.current.notify(TAKE_GONE);
    },
    [newest],
  );

  const play = useCallback(
    (take: LineTake) => {
      if (playing === take.id && (inDaw || player.isPlaying)) return stopFromOutside();
      const { caps: now, read: dawRead, notify: say, passageOf: lineOf, stopChapter: quiet } = live.current;
      const ask = newest.begin();
      pressed.current = ask;
      setFailedId(null);
      if (now === null && dawRead?.failed) void dawRead.retry();
      const name = dawNameOf(now);
      // Stops a DAW preview nobody waits for any more (the deadline passed, or Stop or a newer take came); a stop that failed says where to stop it.
      const token = previewPlayOwner.begin();
      const dropPreview = (): void => stopPreview(name);
      const preview: PlaybackProvider<LineTake> = {
        name,
        readiness: (t) => {
          const declared = playReadiness(now, 'file_preview', !!dawRead?.failed);
          if (!declared.ready) return declared;
          return lineOf(t) ? { ready: true } : { ready: false, why: TAKE_GONE };
        },
        play: async (t, { late }) => {
          const line = lineOf(t)!;
          const mine = asked.current;
          setPlaying(t.id);
          setInDaw(true);
          previewToken.current = token;
          previewHeard.current = false;
          let why: string;
          let final = false;
          try {
            previewPlayOwner.claim(token);
            const result = await daw.previewTake(line.chapterId, line.firstToken, line.lastToken, t.id);
            if (result.ok) {
              // The deadline passed while the DAW was answering (the app plays in its place), or Stop or a newer take came: this preview is stopped, not
              // left beside what plays; a preview a newer take started since is that take's.
              if (late() || asked.current !== mine) {
                previewPlayOwner.stopOrOrphan(token, dropPreview);
                return { played: true };
              }
              previewPlayOwner.settle(token, dropPreview);
              // A DAW that does not say when a preview ends (a script from before it streamed positions) is timed here.
              timer.current = window.setTimeout(
                () => {
                  if (asked.current !== mine) return;
                  // The preview ended by itself: nobody owns it now.
                  previewPlayOwner.release(token);
                  setPlaying(null);
                  setInDaw(false);
                },
                Math.min(t.sourceLength, MAX_PREVIEW_SECONDS) * 1000,
              );
              return { played: true };
            }
            why = result.message;
            // A DAW that is recording keeps the room quiet: the app does not play over it.
            final = result.code === 'recording';
          } catch (error) {
            why = notAskedSentence(name, error);
          }
          // A refusal that comes after the deadline is the DAW's late word: the app plays by then, and its state is not cleared under it.
          previewPlayOwner.release(token);
          if (asked.current === mine && !late()) {
            setPlaying(null);
            setInDaw(false);
          }
          return { played: false, why, ...(final ? { final } : {}) };
        },
      };
      const app: PlaybackProvider<LineTake> = {
        name: APP,
        readiness: () => ({ ready: true }),
        play: (t) => {
          // The DAW did not play it (or answered too late): the take is shown playing in the app, not in the DAW.
          clearTimer();
          setInDaw(false);
          appTake.current = { start: t.sourceStart, of: t.sourceLength };
          player.play({ sourceFile: t.sourceFile, rangeStart: t.sourceStart, rangeEnd: t.sourceStart + t.sourceLength });
          setPlaying(t.id);
          return { played: true };
        },
      };
      quiet();
      stop();
      setPlayed(null);
      // The preview and the app's player are not the DAW's transport, so nothing here waits for a stop to land.
      void startingPlay(stopFromOutside);
      const mine = asked.current;
      setAskingId(take.id);
      // A DAW that has not yet answered may still be recording: the room is kept quiet for it too (a failed capabilities read leaves the check out: the DAW is not known to be there; a failed projectState read does not hold the play back).
      const keepQuiet = now || !dawRead?.failed ? quietWhileRecording(() => daw.projectState(), name) : undefined;
      // A click that plays is never silent for long: a DAW that has not answered the preview passes the take to the app.
      void playThrough([preview, app], take, {
        stillWanted: () => asked.current === mine,
        deadlineMs: PLAY_DEADLINE_MS,
        ...(keepQuiet ? { keepQuiet } : {}),
        onLateRecording: (why) => {
          if (asked.current !== mine || shown.current.playing !== take.id) return;
          // From outside the takes: a comparison run ends too, or it would start the next take over the recording.
          stopFromOutside();
          live.current.notify(why, undefined, true);
        },
      }).then(({ by, notice }) => {
        // This press ended in the app or nowhere: it owns no preview, and an earlier take's preview that landed meanwhile is stopped now.
        if (by !== name) previewPlayOwner.release(token);
        if (asked.current === mine) {
          setAskingId(null);
          if (by === null) {
            setFailedId(take.id);
            // Nothing plays: a preview passed over for being slow had left the take showing Stop.
            setPlaying(null);
            setInDaw(false);
          }
        }
        // Retry only when nothing played: a take that fell back to the app and plays is not offered a Retry, which would stop it.
        if (notice && asked.current === mine) say(notice, by === null ? () => retry(take, ask) : undefined);
      });
    },
    [daw, player, playing, inDaw, stop, stopFromOutside, newest, stopPreview, retry],
  );
  playAgain.current = play;

  // The app's player could not play the take: known in the same render the take stops sounding, so a comparison holds on it and does not move on.
  const unplayable = player.loadError && !inDaw ? playing : null;
  useEffect(() => {
    if (unplayable === null) return;
    const take = live.current.passageOf({ id: unplayable } as LineTake)?.takes.find((x) => x.id === unplayable);
    const ask = pressed.current;
    live.current.notify(takeUnplayable(take?.label ?? 'This take'), take ? () => retry(take, ask) : undefined, true);
  }, [unplayable, retry]);

  useEffect(
    () => () => {
      clearTimer();
      // A preview answered after the page was left is stopped, not left playing.
      asked.current += 1;
      previewPlayOwner.release();
    },
    [],
  );

  const sounding = inDaw || player.isPlaying ? playing : null;
  return {
    played: sounding === null ? null : played,
    playingId: sounding,
    waitingId: askingId ?? failedId ?? unplayable,
    stops,
    play,
    stop: stopFromOutside,
  };
}
