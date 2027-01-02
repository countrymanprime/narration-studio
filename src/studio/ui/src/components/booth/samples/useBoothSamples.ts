import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBoothReadAgain, type BoothReadAgain } from '../useBoothReadAgain';
import { overlay } from '../../../overlay/overlayService';
import type { GuideEntity } from '../../../api/contracts/storyBible';
import type { VoiceSample } from '../../../api/contracts/voiceSamples';
import { NOT_WHILE_RECORDING, type SamplePlayerStatus } from '../../voicesamples/samplePlayerStore';
import { useSamplePlayer } from '../../voicesamples/useSamplePlayer';
import { useVoiceSamples } from '../../voicesamples/useVoiceSamples';
import { NARRATION_CHARACTER_ID } from '../../../api/contracts/character';
import { usePort } from '../../../ports/usePort';
import { prefetchSample, releasePrefetched } from '../../voicesamples/samplePlayerStore';
import { CANT_TELL_START, cantTellSentence, NARRATION_SPEAKER, noSampleSentence, PAUSE_GRACE_MS, SAMPLES_UNREAD } from './boothSamples';

export type BoothSamplesOptions = {
  /** The Story Bible's characters: a speaker label is a character's canonical name. */
  characters: readonly GuideEntity[];
  /** The speakers who speak in this chapter, for the picker's first group. */
  inChapter: ReadonlySet<string>;
  /** `control.recording`: a take is recording. */
  recording: boolean;
  /** A take starts, runs or is being told: no new failed read is said until that is over. */
  hush?: boolean;
  /** Why a play is refused while a take records, when it is not "Not while recording": a take the DAW started is stopped there. */
  recordingWhy?: string;
  /** Whether the DAW has gone quiet, so the page cannot tell if a take is recording, and when it was last heard. */
  recorder: { unknown: boolean; checkedAt: number | null; checkAgain: () => void };
  /** The teleprompter session: whether one is running, whether its listening is paused, and how to pause it or resume it. */
  listening: { active: boolean; paused: boolean; pause: (paused: boolean) => void };
  /** Where a refusal or a failed load is said. */
  notify: (text: string, tone?: 'error') => void;
};

export type BoothSamples = {
  /** The list has been asked for and answered (or failed); until then no speaker has a sample and nothing is refused. */
  loaded: boolean;
  /** The list was never read (the toast says why); a list read before a failed read stays, and this is false. */
  unread: boolean;
  /** The list's part of the page's one Retry. */
  again: BoothReadAgain;
  inChapter: ReadonlySet<string>;
  /** The other names of each character, which typing in a speaker list finds. */
  aliases?: ReadonlyMap<string, readonly string[]>;
  /** A speaker's samples in the host's order (the primary first), including a sample whose clip is missing. */
  samplesOf: (speaker: string) => VoiceSample[];
  /** The sample the quick play uses: the primary when its clip is there, otherwise the first one that can play. */
  primaryOf: (speaker: string) => VoiceSample | undefined;
  /** Why a sample cannot play now (a take is recording, or the DAW cannot be heard), or undefined. */
  refusal: string | undefined;
  /** Plays a sample (pausing a listening session first), or says why it cannot. A press on the one playing restarts it. */
  play: (sample: VoiceSample, speaker: string) => void;
  playPrimary: (speaker: string) => void;
  /** The `V` key: stops the speaker's primary sample if it is the one playing, otherwise plays it, or says there is none to play. */
  toggleSpeaker: (speaker: string) => void;
  stop: () => void;
  /** The sample that is waiting to start, loading or playing. */
  activeId: string | null;
  statusOf: (id: string) => SamplePlayerStatus;
  progressOf: (id: string) => number;
  /** Says why a dimmed control with no sample to play is off, when it is pressed. */
  say: (text: string) => void;
  /** What the polite live region says. */
  announcement: string;
  /** Listening is paused because a sample is playing, not because the narrator paused it. */
  listeningPaused: boolean;
};

/**
 * The Booth's voice samples: which samples each speaker has, the guards (not while a take records, not while the DAW cannot be heard), the one shared
 * player, and the pause of a listening session while a sample plays. The pause follows the phase 5 spike (docs/prds/character-voice-samples.prd.md,
 * the decisions log): when a session is running and not paused, a play asks it to pause, starts the sound one chunk later, and asks it to resume one chunk
 * after the sound ends, stops, fails or is replaced. It resumes only a pause it made: a session the narrator paused stays paused, a resume by the narrator during
 * the sample is honoured, and a session that has ended is left alone. The page that paused is the one that resumes, at once when it unmounts.
 */
export function useBoothSamples(options: BoothSamplesOptions): BoothSamples {
  const { characters, inChapter, recording, recorder, listening } = options;
  const { read, refresh } = useVoiceSamples();
  // Held back while a take records, so it covers no line being read; a read that fails then is said behind "Take saved".
  const again = useBoothReadAgain(read.status === 'failed', refresh, {
    name: 'the voice samples',
    why: read.status === 'failed' ? read.message : undefined,
    hush: options.hush ?? recording,
    quiet: recording,
  });
  const list = read.status === 'ready' ? read.samples : read.status === 'failed' ? read.samples : undefined;
  const player = useSamplePlayer({
    guard: {
      recording,
      ...(options.recordingWhy ? { recordingWhy: options.recordingWhy } : {}),
      ...(recorder.unknown ? { cantTell: cantTellSentence(recorder.checkedAt, Date.now()) } : {}),
    },
    notify: (text, tone) => say(text, tone),
  });
  const cantTellTopic = `cant-tell:${useId()}`;
  // A refusal because the DAW has gone quiet offers a fresh read; the press says it again until the DAW answers.
  const say = (text: string, tone?: 'error') => {
    const { recording: takes, recorder: now, notify } = live.current;
    if (takes || !now.unknown) return tone ? notify(text, tone) : notify(text);
    // The "can't tell" sentence carries an age: it is written again at each say, so Check again answers with the age as it is now.
    const current = text.startsWith(CANT_TELL_START) ? cantTellSentence(now.checkedAt, Date.now()) : text;
    overlay.toast(current, {
      tone,
      topic: cantTellTopic,
      action: {
        label: 'Check again',
        onAction: () => {
          live.current.recorder.checkAgain();
          say(text, tone);
        },
      },
    });
  };
  const unknown = recorder.unknown;
  useEffect(() => {
    if (!unknown) return;
    return () => overlay.dismissTopic(cantTellTopic);
  }, [unknown, cantTellTopic]);
  const unread = read.status === 'failed' && !read.samples;
  const live = useRef({ ...options, player, unread });
  useEffect(() => {
    live.current = { ...options, player, unread };
  });

  const idOf = useMemo(() => {
    const byName = new Map(characters.map((entity) => [entity.canonical_name, entity.id]));
    // Narration is not a Story Bible entry; a character that happens to be called Narration keeps the name.
    if (!byName.has(NARRATION_SPEAKER)) byName.set(NARRATION_SPEAKER, NARRATION_CHARACTER_ID);
    return byName;
  }, [characters]);
  const samplesOf = useCallback(
    (speaker: string): VoiceSample[] => {
      const id = idOf.get(speaker);
      return id && list ? list.samples.filter((sample) => sample.characterId === id) : [];
    },
    [idOf, list],
  );
  const primaryOf = useCallback(
    (speaker: string): VoiceSample | undefined => {
      const mine = samplesOf(speaker).filter((sample) => sample.clipState === 'ok');
      return mine.find((sample) => sample.primary) ?? mine[0];
    },
    [samplesOf],
  );

  const refusal = recording ? (options.recordingWhy ?? NOT_WHILE_RECORDING) : recorder.unknown ? cantTellSentence(recorder.checkedAt, Date.now()) : undefined;

  // The pause of a listening session. `pausedByUs` is the page's own pause; `pauseSentAt` when it was asked; `seenPaused` that the host's state has said so.
  const [waiting, setWaiting] = useState<string | null>(null);
  const waitingRef = useRef<string | null>(null);
  useEffect(() => {
    waitingRef.current = waiting;
  });
  const [listeningPaused, setListeningPaused] = useState(false);
  const generation = useRef(0);
  const pausedByUs = useRef(false);
  const pauseSentAt = useRef(0);
  const seenPaused = useRef(false);
  const startTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const resumeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const stopOwing = () => {
    pausedByUs.current = false;
    seenPaused.current = false;
    setListeningPaused(false);
  };

  const play = useCallback((sample: VoiceSample, speaker: string) => {
    const now = live.current;
    const mine = ++generation.current;
    clearTimeout(startTimer.current);
    clearTimeout(resumeTimer.current);
    const start = () => {
      setWaiting(null);
      live.current.player.play(sample.id, { name: speaker });
    };
    // A refusal is the player's to say; nothing is paused for a sound that will not play.
    const blocked = now.recording || now.recorder.unknown;
    if (blocked || sample.clipState !== 'ok') {
      setWaiting(null);
      if (blocked) now.player.play(sample.id, { name: speaker });
      return;
    }
    let wait = 0;
    if (pausedByUs.current) {
      wait = Math.max(0, PAUSE_GRACE_MS - (Date.now() - pauseSentAt.current));
    } else if (now.listening.active && !now.listening.paused) {
      pausedByUs.current = true;
      seenPaused.current = false;
      pauseSentAt.current = Date.now();
      setListeningPaused(true);
      now.listening.pause(true);
      wait = PAUSE_GRACE_MS;
    }
    if (wait === 0) return start();
    setWaiting(sample.id);
    startTimer.current = setTimeout(() => {
      if (generation.current === mine) start();
    }, wait);
  }, []);

  const stop = useCallback(() => {
    generation.current += 1;
    clearTimeout(startTimer.current);
    setWaiting(null);
    live.current.player.stop();
  }, []);

  const playPrimary = useCallback(
    (speaker: string) => {
      const sample = primaryOf(speaker);
      if (sample) play(sample, speaker);
    },
    [primaryOf, play],
  );

  const toggleSpeaker = useCallback(
    (speaker: string) => {
      const sample = primaryOf(speaker);
      if (!sample) return live.current.notify(live.current.unread ? SAMPLES_UNREAD : noSampleSentence(speaker));
      if (live.current.player.isActive(sample.id) || waitingRef.current === sample.id) return stop();
      play(sample, speaker);
    },
    [primaryOf, play, stop],
  );

  // The primary samples of the characters in this chapter are warmed when the page opens and when the list or the chapter changes, so the first press does
  // not wait for the file. Nothing is warmed while a take records, and nothing ever plays.
  const { voiceSampleMediaUrl } = usePort('voiceSamples');
  useEffect(() => {
    if (recording || !list) return releasePrefetched();
    const urls = new Set<string>();
    for (const speaker of [...inChapter, NARRATION_SPEAKER]) {
      const primary = primaryOf(speaker);
      if (primary) urls.add(voiceSampleMediaUrl(primary.id));
    }
    releasePrefetched(urls);
    for (const url of urls) prefetchSample(url);
  }, [recording, list, inChapter, primaryOf, voiceSampleMediaUrl]);
  useEffect(() => () => releasePrefetched(), []);

  // Once nothing is waiting or playing, a pause the page made is taken back after one chunk's grace.
  const busy = player.status !== 'idle' || waiting !== null;
  useEffect(() => {
    if (busy || !pausedByUs.current) return;
    resumeTimer.current = setTimeout(() => {
      if (!pausedByUs.current) return;
      stopOwing();
      live.current.listening.pause(false);
    }, PAUSE_GRACE_MS);
    return () => clearTimeout(resumeTimer.current);
  }, [busy]);

  // The host's state follows the page's pause; a resume by the narrator after that is theirs, and a session that ended has nothing to resume.
  const { active, paused } = listening;
  useEffect(() => {
    if (!pausedByUs.current) return;
    if (!active) return stopOwing();
    if (paused) seenPaused.current = true;
    else if (seenPaused.current) stopOwing();
  }, [active, paused]);

  // Leaving the page takes the pause back at once; the player stops the sample it started.
  useEffect(
    () => () => {
      clearTimeout(startTimer.current);
      clearTimeout(resumeTimer.current);
      if (pausedByUs.current) {
        pausedByUs.current = false;
        live.current.listening.pause(false);
      }
    },
    [],
  );

  const activeId = waiting ?? player.id;
  const aliases = useMemo(() => new Map(characters.map((entity) => [entity.canonical_name, entity.aliases.map((alias) => alias.text)])), [characters]);
  return {
    loaded: read.status !== 'loading',
    unread,
    again,
    inChapter,
    aliases,
    samplesOf,
    primaryOf,
    refusal,
    play,
    playPrimary,
    toggleSpeaker,
    stop,
    say,
    activeId,
    statusOf: (id) => (waiting === id ? 'loading' : player.isActive(id) ? player.status : 'idle'),
    progressOf: (id) => (player.isActive(id) ? player.progress : 0),
    announcement: player.announcement,
    listeningPaused,
  };
}
