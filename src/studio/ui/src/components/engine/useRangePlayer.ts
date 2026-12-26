import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppliedOutput, type OutputPrefs } from './outputPrefs';
import { onPlayStart } from '../../playback/onePlay';
import { refusedForRecording, registerAppAudio } from '../../playback/appAudio';

// Fixed lead-in/trail-off ("pre/post roll") around a matched span. Not a setting (YAGNI): nothing calls for
// narrator tuning, and a constant keeps both audition sides consistent.
export const AUDITION_PRE_ROLL_SECONDS = 1.5;
export const AUDITION_POST_ROLL_SECONDS = 1.5;

export type AuditionRange = {
  sourceFile: string;
  rangeStart: number;
  rangeEnd: number;
};

/**
 * Plays one raw source range - a take-review finding member's own source file and matched span -
 * with a fixed pre/post roll, through the same `/media` route the audio engine panel player streams from
 * (no REAPER mutation: the app already has read access to the file). Two independent instances
 * (one per audition side) give the side-by-side A/B comparison; each stops itself at
 * `rangeEnd + AUDITION_POST_ROLL_SECONDS` instead of playing to the end of the whole source file,
 * and can loop back to `rangeStart - AUDITION_PRE_ROLL_SECONDS`.
 */
export function useRangePlayer(
  mediaUrl: (sourceFile: string) => string,
  // Proof's Play ±3 s plays a note with 3 s either side; every audition keeps the fixed roll above.
  roll: { pre: number; post: number } = { pre: AUDITION_PRE_ROLL_SECONDS, post: AUDITION_POST_ROLL_SECONDS },
  // The narrator's volume, mute, speed and output (Editing's output controls); absent leaves the element as the webview makes it.
  output?: OutputPrefs,
  // Told where the audio is (source seconds) as it plays, for a caller that shows it.
  onTime?: (time: number) => void,
) {
  const audioRef = useRef<HTMLAudioElement | undefined>(undefined);
  if (!audioRef.current) audioRef.current = new Audio();
  const getAudio = useCallback(() => audioRef.current, []);
  useAppliedOutput(getAudio, output);

  const [range, setRange] = useState<AuditionRange>();
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loop, setLoop] = useState(false);

  const rangeRef = useRef(range);
  rangeRef.current = range;
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const rollRef = useRef(roll);
  rollRef.current = roll;
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  useEffect(() => {
    const audio = audioRef.current!;
    const onTimeUpdate = () => {
      const active = rangeRef.current;
      if (!active) return;
      onTimeRef.current?.(audio.currentTime);
      const stopAt = active.rangeEnd + rollRef.current.post;
      if (audio.currentTime < stopAt) return;
      if (loopRef.current) {
        audio.currentTime = Math.max(0, active.rangeStart - rollRef.current.pre);
        audio.play().catch((reason: unknown) => {
          // A newer play() interrupting this one (the narrator switched reads mid-loop) is expected, not a failure.
          if (reason instanceof DOMException && reason.name === 'AbortError') return;
          setIsPlaying(false);
          setLoadError(true);
        });
      } else {
        audio.pause();
        setIsPlaying(false);
      }
    };
    const onError = () => {
      setIsPlaying(false);
      setLoadError(true);
    };
    // A file that ends before the range does (or before its roll after) is over too.
    const onEnded = () => setIsPlaying(false);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('error', onError);
    };
  }, []);

  // Unmount (dialog closed): stop playback rather than leaving audio running behind a closed dialog.
  useEffect(() => () => audioRef.current?.pause(), []);

  // `at` starts the range part way in, at a time in its own source file (the Takes panel's A/B swaps to the same word of
  // the other take); by default it starts at the range's lead-in.
  const play = useCallback(
    (next: AuditionRange, at?: number) => {
      if (refusedForRecording()) return;
      const audio = audioRef.current!;
      setLoadError(false);
      setRange(next);
      audio.src = mediaUrl(next.sourceFile);
      audio.currentTime = Math.max(0, at ?? next.rangeStart - rollRef.current.pre);
      setIsPlaying(true);
      audio.play().catch((reason: unknown) => {
        // A newer play() interrupting this one (switching reads quickly) is expected, not a failure.
        if (reason instanceof DOMException && reason.name === 'AbortError') return;
        setIsPlaying(false);
        setLoadError(true);
      });
    },
    [mediaUrl],
  );

  const stop = useCallback(() => {
    audioRef.current!.pause();
    setIsPlaying(false);
  }, []);

  // Something else starting to play takes the audio (playback/onePlay.ts).
  useEffect(() => onPlayStart(stop), [stop]);
  const sounding = useRef(isPlaying);
  sounding.current = isPlaying;
  useEffect(
    () =>
      registerAppAudio(
        () => {
          if (!sounding.current) return false;
          stop();
          return true;
        },
        () => sounding.current,
      ),
    [stop],
  );

  /** Where the audio is now, in its source file's seconds. */
  const position = useCallback(() => audioRef.current!.currentTime, []);

  return { isPlaying, loadError, loop, setLoop, play, stop, position, activeRange: range };
}
