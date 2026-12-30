// The browser mock's teleprompter. It replays a stream recorded from the real
// ScriptTracker (see src/studio/sidecars/manuscript-teleprompter/spikes/record_mock_stream.py),
// rescaled onto whichever chapter is being read, so the highlight moves the way
// it does against the live sidecar: it leads the confirmed words, pauses, and
// re-reads an earlier sentence.
import recordedStream from './teleprompterRecording.json';
import { recordedStreamSchema } from './schemas/teleprompter';
import { parseWire } from './wire/parseWire';
import { CREDITS_LABEL, creditsParagraphs, tokenize, wordOffsets, type CreditsKind } from '../components/booth/readerModel';
import { mockRecordedEnd } from './chapterTrackMatchMock';
import { DAW_ANSWERS, recordingFromAnswer } from '../fixtures/daw';
import { seedLastReading, seedLocateResult, seedTrackMatch, type LocateDraft, type MockResumeSeed } from './resumeMockSeed';
import type {
  ChapterTrackMatch,
  ManuscriptChapter,
  ManuscriptParagraph,
  ReadAloudReaperState,
  ReadAloudRecording,
  TeleprompterApi,
  TeleprompterReaperInput,
  TeleprompterDevice,
  TeleprompterEngine,
  TeleprompterEvent,
  TeleprompterFlag,
  TeleprompterFlagCheck,
  TeleprompterFlagFinding,
  TeleprompterFlagSave,
  TeleprompterLocateResult,
  TeleprompterLocated,
  TeleprompterModelRequired,
  TeleprompterPosition,
  TeleprompterReading,
  TeleprompterDawSource,
  TeleprompterResumePlace,
  TeleprompterResumeVerdict,
  TeleprompterScript,
  TeleprompterStartResult,
  TeleprompterState,
  TracksProject,
} from '../types';
import { brand } from '../brand.gen';
import { clamp } from '../clamp';

const recording = parseWire(recordedStreamSchema, recordedStream, { boundary: 'mock.recording', payload: 'teleprompterRecording.json' });
const recordingSeconds = recording.events.at(-1)?.t ?? 1;

/**
 * How fast the mock narrator reads: an average speaking rate, 150 words a minute (2.5 words a second). The recorded read-through (100 words) is
 * replayed one block of that many words after another at this pace, never stretched over the whole chapter, so the Booth's highlight moves as fast
 * as a person reads and no faster. The recording's own pauses and re-reads, at sentence ends among them, stay in each block.
 */
export const MOCK_READING_WORDS_PER_MINUTE = 150;
const SECONDS_PER_WORD = 60 / MOCK_READING_WORDS_PER_MINUTE;
// A session shorter than this (a few words of credits) still takes this long, as a narrator would.
const MIN_REPLAY_SECONDS = 8;
const HEARD_WORDS = 6;
const SEED_WORDS_INTO_TEXT = 30;
// Where the mock's tail-audio locate says a recorded chapter stopped (a fraction of its words), how many words before
// that it "heard", and how much it "transcribed" (the host's teleprompter.DefaultTailSeconds).
const MOCK_RESUME_FRACTION = 0.6;
const MOCK_HEARD_WORDS = 70;
const MOCK_TAIL_SECONDS = 30;
const SENTENCE_END = /[.!?…]["'”’)\]]*$/;

/**
 * `ended` is a session that stopped itself at the end of the chapter (the host's auto-stop); `flagged` is `listening`
 * further into the text, with a session's suspected flags already raised; `checked` is `flagged` after the trailing
 * confirmation pass has judged two of them: the first confirmed, the last cleared.
 */
export type TeleprompterSeed = 'listening' | 'waiting' | 'done' | 'ended' | 'flagged' | 'checked';

/** `?mockReaperState=`: what `readAloudReaperState` answers for every chapter (each status). */
export const MOCK_REAPER_SEEDS = [
  'ready',
  'not_armed',
  'other_armed',
  'several_armed',
  'no_link',
  'recording_here',
  'recording_elsewhere',
  'unavailable',
] as const;
export type MockReaperSeed = (typeof MOCK_REAPER_SEEDS)[number];

/** `?mockReaperInput=`: what `teleprompterReaperInput` answers (unset: REAPER records from the first microphone listed). */
export const MOCK_REAPER_INPUT_SEEDS = ['matched', 'uncertain', 'no_match', 'reaper_no_device', 'daw_cannot_report'] as const;
export type MockReaperInputSeed = (typeof MOCK_REAPER_INPUT_SEEDS)[number];

// The host's answers (src/studio/desktop/teleprompterinput.go), in the same words, over the mock's own microphone list.
function mockReaperInput(seed: MockReaperInputSeed, devices: string[]): TeleprompterReaperInput {
  const [first = 'Microphone Array (Realtek(R) Audio)'] = devices;
  switch (seed) {
    case 'matched':
      return {
        status: 'matched',
        reaperDevice: first,
        inputChannel: 'Input 1',
        outputDevice: 'Speakers (Realtek(R) Audio)',
        device: first,
        candidates: [],
        message: `REAPER records from "${first}", so the Booth listens to "${first}".`,
      };
    case 'uncertain':
      return {
        status: 'uncertain',
        reaperDevice: 'Focusrite USB ASIO',
        candidates: devices,
        message: `REAPER records from "Focusrite USB ASIO", which could be any of ${devices.length} microphones here. Pick the one REAPER uses.`,
      };
    case 'no_match':
      return {
        status: 'no_match',
        reaperDevice: 'ASIO4ALL v2',
        candidates: [],
        message: 'REAPER records from "ASIO4ALL v2", which does not match a microphone here. Choose the microphone in Record options.',
      };
    case 'reaper_no_device':
      return {
        status: 'unavailable',
        reason: 'reaper_no_device',
        candidates: [],
        message: 'REAPER did not say which input device it has open. Choose the microphone in Record options.',
      };
    case 'daw_cannot_report':
      return {
        status: 'unavailable',
        reason: 'daw_cannot_report',
        candidates: [],
        message: 'Audacity cannot report which microphone it records from, so the Booth listens to the one chosen in Record options.',
      };
  }
}

// The host's auto-stop (src/studio/desktop/internal/teleprompter/autostop.go): the same delay and messages, so a replay that
// reaches the end of the chapter ends itself the way a live session does.
const AUTO_STOP_MS = 5000;
const LISTENING = 'Listening…';
const AUTO_STOP_ARMED = 'Reached the end of the chapter. Stopping in 5 seconds unless you keep reading.';
const AUTO_STOPPED = 'Stopped at the end of the chapter.';
const FLAGGED_WORDS_INTO_TEXT = 70;

type Deps = {
  ready: Promise<unknown>;
  chapters: () => ManuscriptChapter[];
  paragraphs: () => ManuscriptParagraph[];
  /** The rendered opening or closing credits text, as the host's creditsScript renders it; undefined when there is no template of the kind. */
  creditsText: (kind: CreditsKind) => string | undefined;
  /** The first-use gate's answer for the engine's model, or undefined when it is installed. */
  assetRequired: (engine: TeleprompterEngine) => Extract<TeleprompterStartResult, { status: 'asset_required' }> | undefined;
  /** The chapter's track match, as the mock's ChapterTrackMatch answers it (the locate starts from it). */
  trackMatch: (chapterId: string) => ChapterTrackMatch;
  tracksProject: TracksProject;
  /** Boots already part-way through a chapter, as a session the host kept running. */
  seed?: TeleprompterSeed;
  /** What `teleprompterDevices` reports (an empty list exercises the picker's no-devices fallback). */
  devices: TeleprompterDevice[];
  /** Which resume card state `teleprompterLocate` answers (see `MockResumeSeed`); unset, the mock project's tracks decide. */
  resume?: MockResumeSeed;
  /** `?mockRoomTone=`: the room tone in dBFS kept for every microphone; unset, none has been measured. */
  roomTone?: number;
  /** `?mockLevel=`: every level the mock sends is this RMS in dBFS (a still meter for a capture); unset, it moves like speech. */
  level?: number;
  /** `?mockReaperState=`: what `readAloudReaperState` answers; unset, the chapter's track is ready. */
  reaper?: MockReaperSeed;
  /** `?mockReaperInput=`: what `teleprompterReaperInput` answers; unset, REAPER records from the first microphone listed. */
  reaperInput?: MockReaperInputSeed;
  /** The mock DAW's record gate (dawMock.ts): a start or stop it refuses is refused here with its sentence; one it allows moves the transport. */
  /** Whether the mock DAW is recording, whoever started it: the host answers `recording_here` for a take on the chapter's armed lane (the app's own too), else `recording_elsewhere`. */
  dawRecording?: () => boolean;
  /** Whether the chapter has a link now (the narrator linked or created its track during the session): `no_link` then answers as `ready`. */
  linked?: (chapterId: string) => boolean;
  /**
   * Keeps a finding `teleprompterSaveFlags` made in the findings store (the host writes it to the chapter's findings file, where
   * `findingsReview` finds it) and answers the review the store holds: a decision made there, such as an Undo, outlives the save. Unset,
   * the saved findings are answered from this mock alone.
   */
  keepFlagFinding?: (finding: TeleprompterFlagFinding, dismissed: boolean) => Promise<TeleprompterFlagFinding['review']>;
  dawRecord?: (kind: 'start' | 'stop' | 'stopAny') => { reason: 'standalone' | 'unlinked' | 'unavailable' | 'not_our_recording'; message: string } | null;
};

const MOCK_REAPER_TRACK = '{11111111-1111-4111-8111-111111111111}';

// The host's answers (src/studio/desktop/readaloudreaper.go), in the same words, for a chapter titled `title`.
function mockReaperState(seed: MockReaperSeed, title: string): ReadAloudReaperState {
  const asked = (status: ReadAloudReaperState['status'], armedCount: number, message: string, recording = false): ReadAloudReaperState => ({
    status,
    message,
    trackGuid: MOCK_REAPER_TRACK,
    armedCount,
    playing: recording,
    recording,
  });
  switch (seed) {
    case 'ready':
      return asked('ready', 1, `The track for "${title}" is armed and ready.`);
    case 'not_armed':
      return asked('not_armed', 0, `The track for "${title}" is not armed in REAPER.`);
    case 'other_armed':
      return asked('other_armed', 1, `Another track is armed in REAPER, not the one for "${title}".`);
    case 'several_armed':
      return asked('several_armed', 3, `3 tracks are armed in REAPER. Only the track for "${title}" should be.`);
    case 'recording_here':
      return asked('recording_here', 1, `REAPER is recording on the track for "${title}".`, true);
    case 'recording_elsewhere':
      return asked('recording_elsewhere', 1, 'REAPER is already recording. Stop it in REAPER before recording with reading.', true);
    case 'no_link':
      return {
        status: 'no_link',
        reason: 'unlinked',
        message: `"${title}" has no linked track. Link it to its REAPER track in the audio engine panel.`,
        playing: false,
        recording: false,
      };
    case 'unavailable':
      return {
        status: 'unavailable',
        reason: 'standalone',
        message: 'REAPER is not connected to this app. To record with reading, open REAPER; the app connects to it by itself.',
        playing: false,
        recording: false,
      };
  }
}

// What the DAW answers while it records, per seed: the lane armed alone is the chapter's own (`ready`); any other arming is a take elsewhere, with the count of
// tracks the seed arms (none, another one, several), which the Booth words as the reason it does not follow the take.
const ARMED_WHILE_RECORDING: Partial<Record<MockReaperSeed, number>> = { not_armed: 0, other_armed: 1, several_armed: 3 };
function mockRecordingState(seed: MockReaperSeed, title: string): ReadAloudReaperState {
  if (seed === 'ready') return mockReaperState('recording_here', title);
  return { ...mockReaperState('recording_elsewhere', title), armedCount: ARMED_WHILE_RECORDING[seed] ?? 1 };
}

// `?mockReaper=` doubles as ReadAloudRecordStart/ReadAloudRecordStop's mock, so a story or test that sets up a chapter as `not_armed` sees
// arming and starting agree with the read-only state `readAloudReaperState` answers for the same chapter.
function mockReadAloudRecording(seed: MockReaperSeed, kind: 'start' | 'stop', title: string): ReadAloudRecording {
  if (seed === 'unavailable')
    return {
      outcome: 'refused',
      reason: 'standalone',
      message: 'REAPER is not connected to this app. To record with reading, open REAPER; the app connects to it by itself.',
    };
  // ReadAloudRecordStop takes no chapter id (it stops whatever this app is recording), so no_link only refuses a start.
  if (kind !== 'stop' && seed === 'no_link')
    return { outcome: 'refused', reason: 'unlinked', message: `"${title}" has no linked track. Link it to its REAPER track in the audio engine panel.` };
  // REAPER leaves one "Recorded media" point per stop (docs/research/reaper-recording-undo-2026-10-23.md).
  if (kind === 'stop') return { outcome: 'stopped', restored: 0, kept: 0, undoPoints: 1 };
  switch (seed) {
    case 'ready':
      return { outcome: 'started', trackGuid: MOCK_REAPER_TRACK, position: 0 };
    case 'not_armed':
      return { outcome: 'refused', reason: 'not_armed', message: 'No track is armed in REAPER.' };
    // Record arms the chapter's track alone before it starts, so the other arms are no reason to refuse.
    case 'other_armed':
    case 'several_armed':
      return { outcome: 'started', trackGuid: MOCK_REAPER_TRACK, position: 0 };
    case 'recording_here':
    case 'recording_elsewhere':
      return { outcome: 'refused', reason: 'already_recording', message: 'REAPER is already recording.' };
    default:
      // Unreachable: 'unavailable' and (for start) 'no_link' all returned above.
      return { outcome: 'refused', reason: 'unlinked', message: `"${title}" has no linked track. Link it to its REAPER track in the audio engine panel.` };
  }
}

// The chapter title as the host's displayTitle joins it (readaloudreaper.go), reused by the read-only state and the record mocks so
// a refusal names the chapter the same way in both.
function chapterDisplayTitle(chapter: ManuscriptChapter): string {
  return chapter.title
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(': ');
}

// A level as the sidecar's meter sends it: the peak sits about 9 dB over the RMS (a sine is 3 dB; speech is peakier), both in [-100, 0].
function mockLevelEvent(rms: number): TeleprompterEvent {
  const roundedLevel = (value: number) => Math.round(clamp(value, -100, 0) * 10) / 10;
  return { type: 'level', peak: roundedLevel(rms + 9), rms: roundedLevel(rms) };
}

const idle: TeleprompterState = {
  phase: 'idle',
  message: 'Choose a chapter to start the teleprompter.',
  engine: null,
  chapter: null,
  paused: false,
  coldRead: false,
  script: null,
  position: null,
};

function buildScript(chapter: ManuscriptChapter, paragraphs: ManuscriptParagraph[]): { script: TeleprompterScript; words: string[] } {
  // The title span is the heading read aloud, the title's words and then the subtitle's - the same as the real sidecar
  // (chapter_script.py, #2251 item 7), so the Booth's heading lines follow the mock's reading as they follow the host's.
  const titleWords = [...tokenize(chapter.title), ...tokenize(chapter.subtitle ?? '')];
  const words = [...titleWords];
  const spans: TeleprompterScript['spans'] = [{ kind: 'title', id: chapter.id, index: null, start: 0, count: titleWords.length }];
  for (const paragraph of paragraphs.filter((item) => item.chapterId === chapter.id)) {
    const paragraphWords = tokenize(paragraph.text);
    spans.push({ kind: 'paragraph', id: paragraph.id, index: paragraph.index, start: words.length, count: paragraphWords.length });
    words.push(...paragraphWords);
  }
  return { script: { type: 'script', chapter: { id: chapter.id, title: chapter.title }, tokens: words.length, spans }, words };
}

/** The sentence holding word `last`, bounded the way locate.py bounds it (sentence ends and paragraph starts). */
function sentenceAround(words: string[], last: number, breaks: Set<number>): { start: number; end: number; text: string } {
  let start = last;
  while (start > 0 && !breaks.has(start) && !SENTENCE_END.test(words[start - 1])) start -= 1;
  let end = last + 1;
  while (end < words.length && !breaks.has(end) && !SENTENCE_END.test(words[end - 1])) end += 1;
  return { start, end, text: words.slice(start, end).join(' ') };
}

// The browser mock's stand-in for TeleprompterLocate (src/studio/desktop/teleprompterlocate.go): the host's statuses
// from the mock project's track match, and for a readable track a confident resume word part-way into the chapter. The
// real placement (Whisper over the tail, the tracker's alignment) happens only in the sidecar.
function mockLocate(
  match: ChapterTrackMatch,
  project: TracksProject,
  { script, words }: { script: TeleprompterScript; words: string[] },
  trackGuid: string | undefined,
  modelRequired: TeleprompterModelRequired | undefined,
): LocateDraft {
  const picked = trackGuid ?? match.track?.trackGuid;
  const track = picked === undefined ? undefined : project.tracks.find((entry) => entry.guid === picked);
  if (picked !== undefined && !track) throw new Error('that track is not in the selected REAPER project');
  const base = { match, track: track ? { guid: track.guid, name: track.name, index: track.index } : null, recordedEnd: null, tail: null, located: null };
  if (!track) return { ...base, status: 'no_track' };
  // The mock has no live REAPER: every track it reads is the saved project's, at the end of its audio.
  const read = { ...base, dawSource: 'saved' as const, dawAt: 'end' as const };
  const recordedEnd = mockRecordedEnd(track);
  if (!recordedEnd) return { ...read, status: 'no_recording' };
  if (!recordedEnd.sourceAvailable) return { ...read, recordedEnd, status: 'source_missing' };
  if (!recordedEnd.supported) return { ...read, recordedEnd, status: 'source_unsupported' };
  if (modelRequired) return modelRequired;
  const word = Math.max(1, Math.round(words.length * MOCK_RESUME_FRACTION));
  const heard = words.slice(Math.max(0, word - MOCK_HEARD_WORDS), word);
  const located: TeleprompterLocated = {
    word,
    last: word - 1,
    sentence: sentenceAround(words, word - 1, new Set(script.spans.map((span) => span.start))),
    confidence: 0.84,
    confident: true,
    matched: heard.length,
    heard: heard.length,
    runnerUp: 4,
    tokens: words.length,
    heardText: heard.join(' '),
  };
  const tail = { from: Math.max(recordedEnd.sourceStart, recordedEnd.sourceTime - MOCK_TAIL_SECONDS), to: recordedEnd.sourceTime };
  return { ...base, recordedEnd, tail, located, status: 'found' };
}

// The host's teleprompter.ResumeTolerance: how many words apart the two places may be and still agree.
const RESUME_TOLERANCE = 10;
const WORD_CHAR = /[\p{L}\p{N}_']/u;

/**
 * The mock's stand-in for teleprompter.Reconcile (src/studio/desktop/internal/teleprompter/reconcile.go), so every verdict the
 * resume prompt renders can be seen without a host. The Go function is the one that is tested; this follows its rules.
 */
function mockReconcile(
  located: TeleprompterLocated | null,
  reading: TeleprompterReading | null,
  words: string[],
  breaks: Set<number>,
  source: TeleprompterDawSource = 'saved',
): TeleprompterResumeVerdict {
  const tokens = words.length;
  const wordsLeft = (from: number) => words.slice(Math.max(0, from)).some((word) => WORD_CHAR.test(word));
  const sentenceStart = (word: number) => sentenceAround(words, Math.min(Math.max(word - 1, 0), tokens - 1), breaks).start;
  const place = (word: number, confident: boolean): TeleprompterResumePlace => ({
    word,
    number: word + 1,
    sentence: tokens > 0 ? sentenceAround(words, clamp(word - 1, 0, tokens - 1), breaks) : null,
    confident,
  });
  const daw = located?.word != null && located.tokens === tokens ? { ...place(located.word, located.confident), source } : null;
  const prompter = reading && reading.tokens === tokens && reading.read > 0 ? place(reading.read, true) : null;
  const verdict: TeleprompterResumeVerdict = { kind: 'none', start: null, daw, prompter, tokens };
  if (!daw && !prompter) return verdict;
  if (!daw) return prompter && wordsLeft(prompter.word) ? { ...verdict, kind: 'prompter_only' } : verdict;
  if (!prompter) return { ...verdict, kind: wordsLeft(daw.word) ? 'daw_only' : 'complete' };
  const near = Math.abs(daw.word - prompter.word) <= RESUME_TOLERANCE || sentenceStart(daw.word) === sentenceStart(prompter.word);
  if (!wordsLeft(daw.word)) {
    if (daw.confident) return { ...verdict, kind: 'complete' };
    return near ? { ...verdict, kind: 'complete', confirmedBy: 'prompter' } : { ...verdict, kind: 'disagree' };
  }
  if (!near) return { ...verdict, kind: 'disagree' };
  return { ...verdict, kind: 'agree', start: daw.word, ...(daw.confident ? {} : { confirmedBy: 'prompter' as const }) };
}

/** The locate draft with the chapter's seeded last reading and the verdict, as the host's `withResumeVerdict` adds them. */
function withMockVerdict(
  draft: LocateDraft,
  seed: MockResumeSeed | undefined,
  chapterId: string,
  { script, words }: { script: TeleprompterScript; words: string[] },
): TeleprompterLocateResult {
  if (draft.status === 'asset_required') return draft;
  const lastReading = seedLastReading(seed, chapterId, draft.located?.word ?? null, words.length);
  // REAPER recording onto the track: nothing is offered, not even the last reading (the host's withResumeVerdict).
  if (draft.status === 'recording') return { ...draft, lastReading, verdict: { kind: 'none', start: null, daw: null, prompter: null, tokens: words.length } };
  const breaks = new Set(script.spans.map((span) => span.start));
  return { ...draft, lastReading, verdict: mockReconcile(draft.located, lastReading, words, breaks, draft.dawSource) };
}

/** The mock of the sidecar's `text_script` for the credits: one paragraph span per line with words, no title span. */
function buildCreditsScript(kind: CreditsKind, text: string): { script: TeleprompterScript; words: string[] } {
  const words: string[] = [];
  const spans: TeleprompterScript['spans'] = creditsParagraphs(kind, text).map((paragraph) => {
    const lineWords = tokenize(paragraph.text);
    const span = { kind: 'paragraph' as const, id: paragraph.id, index: null, start: words.length, count: lineWords.length };
    words.push(...lineWords);
    return span;
  });
  return { script: { type: 'script', chapter: { id: `credits-${kind}`, title: CREDITS_LABEL[kind] }, tokens: words.length, spans }, words };
}

const position = (read: number, status: TeleprompterPosition['status']): TeleprompterPosition => ({
  type: 'position',
  read,
  committed: read,
  status,
  jump: null,
  skipped: null,
});

/** A recorded flag moved onto a chapter of another length; a flag over words keeps at least one word, an extra stays zero-width. */
function scaleFlag(flag: TeleprompterFlag, scale: (value: number) => number): TeleprompterFlag {
  const start = scale(flag.start);
  const end = flag.kind === 'extra' ? start : Math.max(start + 1, scale(flag.end));
  return { ...flag, start, end };
}

const FLAG_CONFIDENCE_REASON =
  'Suspected from live speech recognition while reading aloud: the engine can mishear a correct read, so this has no score and is not proof. Transcript Compare over the recorded take is authoritative.';
/** A misread's score: the host's is how alike the two words sound (internal/soundalike); the mock gives one fixed value. */
const MOCK_MISREAD_CONFIDENCE = 0.5;
const MISREAD_CONFIDENCE_REASON =
  'Suspected from live speech recognition while reading aloud: the engine can mishear a correct read, so this is not proof. Transcript Compare over the recorded take is authoritative. Scored by how alike the words are in letters and sound.';

/**
 * The mock of `TeleprompterSaveFlags` (`src/studio/desktop/teleprompterflags.go`): the same id rule in spirit (chapter,
 * paragraph, kind and words, so a repeat is one finding), a dismissal kept per id and heard text, and the same record shape.
 */
function createFlagStore(deps: Pick<Deps, 'chapters' | 'paragraphs' | 'keepFlagFinding'>) {
  const dismissed = new Set<string>();
  return async (chapterId: string, flags: TeleprompterFlagSave[]): Promise<TeleprompterFlagFinding[]> => {
    await Promise.resolve();
    const chapter = deps.chapters().find((item) => item.id === chapterId);
    return Promise.all(
      flags.map(async (flag) => {
        const paragraph = deps.paragraphs().find((item) => item.id === flag.paragraphId && item.chapterId === chapterId);
        if (!paragraph) throw new Error(`paragraph "${flag.paragraphId}" is not in chapter "${chapterId}"`);
        const offsets = wordOffsets(paragraph.text);
        if (flag.wordStart < 0 || flag.wordEnd <= flag.wordStart || flag.wordEnd > offsets.length)
          throw new Error(`words [${flag.wordStart}, ${flag.wordEnd}) are not within the paragraph`);
        const words = offsets.slice(flag.wordStart, flag.wordEnd).map(([from, to]) => paragraph.text.slice(from, to));
        const extra = flag.kind === 'extra';
        const start = offsets[flag.wordStart][0];
        const id = `${chapterId}:${paragraph.id}:${flag.kind}:${flag.wordStart}-${flag.wordEnd}`;
        const version = flag.heard.trim().toLowerCase();
        if (flag.dismissed && !deps.keepFlagFinding) dismissed.add(`${id}\u001f${version}`);
        const finding: TeleprompterFlagFinding = {
          schema_version: 1,
          id,
          analyzer: 'teleprompter',
          project: { path: 'C:/Projects/Alice', output_path: `${brand.identity.projectFolder}/findings/teleprompter/${chapterId}.json` },
          source: {},
          manuscript: {
            chapter_id: chapterId,
            ...(chapter ? { chapter_title: chapter.title } : {}),
            ...(extra ? {} : { expected: words.join(' ') }),
            ...(flag.heard ? { recorded: flag.heard } : {}),
            span: { paragraph_id: paragraph.id, start, end: extra ? start : offsets[flag.wordEnd - 1][1] },
          },
          category: flag.kind === 'restart' ? 'pickup' : 'transcript_discrepancy',
          severity: flag.kind === 'misread' || flag.kind === 'skipped' ? 'warning' : 'info',
          confidence: flag.kind === 'misread' && flag.heard.trim() ? MOCK_MISREAD_CONFIDENCE : null,
          evidence_version: `mock:${version}`,
          confidence_reason: flag.kind === 'misread' && flag.heard.trim() ? MISREAD_CONFIDENCE_REASON : FLAG_CONFIDENCE_REASON,
          evidence: {
            kind: flag.kind,
            heard: flag.heard,
            suspected: true,
            script_words: [flag.scriptStart, flag.scriptEnd],
            ...(extra ? { before: words.join(' ') } : {}),
          },
          review: { status: dismissed.has(`${id}\u001f${version}`) ? 'dismissed' : 'unreviewed' },
        };
        return deps.keepFlagFinding ? { ...finding, review: await deps.keepFlagFinding(finding, flag.dismissed) } : finding;
      }),
    );
  };
}

/** A chapter's last reading as the host writes it at session end, for the mock of the locate result. */
export function mockLastReading(chapterId: string, read: number, tokens: number): TeleprompterReading {
  return { version: 1, chapterId, read: Math.min(read, tokens), tokens, scriptHash: '0'.repeat(64), status: 'listening', endedAt: '2026-09-24T21:04:00Z' };
}

export function createTeleprompterMock(deps: Deps): TeleprompterApi {
  const stateSubscribers = new Set<(state: TeleprompterState) => void>();
  const eventSubscribers = new Set<(event: TeleprompterEvent) => void>();
  let state: TeleprompterState = { ...idle };
  let timers: ReturnType<typeof setTimeout>[] = [];
  let autoStop: ReturnType<typeof setTimeout> | undefined;
  let seeding: Promise<void> | undefined;
  // Set once a DAW take has been stopped here: where the recording ends is then not known to the mock (`teleprompterLocate`).
  let tookATake = false;
  // `no_link` holds until the narrator links the chapter (or creates its track): the host then reads the new link, as it would.
  const seedFor = (chapterId: string): MockReaperSeed => {
    const seed = deps.reaper ?? 'ready';
    return seed === 'no_link' && deps.linked?.(chapterId) ? 'ready' : seed;
  };
  let metering = false;
  // The words of the session running now, so a resume replays on from where the pause left it.
  let sessionWords: string[] = [];
  // The replay's steps carry a level each (no timer of their own), so a session's meter moves and ends with it.
  const levelAt = (step: number) => mockLevelEvent(deps.level ?? -24 + 6 * Math.sin(step * 1.7));

  const clone = (): TeleprompterState => JSON.parse(JSON.stringify(state));
  const publish = () => stateSubscribers.forEach((notify) => notify(clone()));
  // A driver unplugs the microphone the session listens to: the session ends in an error with the sidecar's sentence. The take itself is the DAW's.
  if (typeof window !== 'undefined') {
    window.__NARRATION_MOCK_TELEPROMPTER__ = {
      failListening: (message) => {
        cancelAutoStop();
        cancelReplay();
        state = { ...state, phase: 'error', message };
        publish();
      },
    };
  }
  const emit = (event: TeleprompterEvent) => {
    if (event.type === 'script') state = { ...state, script: event, position: null };
    if (event.type === 'position') state = { ...state, position: event };
    eventSubscribers.forEach((notify) => notify(JSON.parse(JSON.stringify(event))));
    if (event.type === 'position') trackAutoStop(event.status === 'done');
  };
  const cancelAutoStop = () => {
    clearTimeout(autoStop);
    autoStop = undefined;
  };
  // Armed by the first done position of a running session, cancelled by any later position that is not done.
  const trackAutoStop = (done: boolean) => {
    if (!done) {
      if (autoStop === undefined) return;
      cancelAutoStop();
      state = { ...state, message: LISTENING };
      publish();
      return;
    }
    // A cold read never ends itself (the host's trackAutoStopLocked).
    if (autoStop !== undefined || state.phase !== 'running' || state.coldRead) return;
    autoStop = setTimeout(() => {
      autoStop = undefined;
      cancelReplay();
      state = { ...state, phase: 'stopped', message: AUTO_STOPPED };
      publish();
    }, AUTO_STOP_MS);
    state = { ...state, message: AUTO_STOP_ARMED };
    publish();
  };
  const cancelReplay = () => {
    timers.forEach(clearTimeout);
    timers = [];
    cancelAutoStop();
  };
  const stopMeter = () => {
    if (!metering) return;
    metering = false;
    emit({ type: 'meter_stopped', error: null });
  };
  const findChapter = (query: string) => deps.chapters().find((chapter) => chapter.id === query || chapter.title === query);
  // What the record calls take for a chapter: a chapter of the manuscript, or one of the two credits, which record on a track of their own
  // (the Booth passes `credits-opening` and `credits-closing`, as the host's coverage ids them).
  const recordTarget = (chapterId: string): { title: string } | null => {
    const chapter = findChapter(chapterId);
    if (chapter) return { title: chapterDisplayTitle(chapter) };
    const credits = /^credits-(opening|closing)$/.exec(chapterId);
    return credits ? { title: CREDITS_LABEL[credits[1] === 'opening' ? 'opening' : 'closing'] } : null;
  };
  type Planned = { id: string; built: ReturnType<typeof buildScript> };
  const planChapter = (query: string): Planned => {
    const chapter = findChapter(query);
    if (!chapter) throw new Error(`Chapter ${query} was not found among the narration chapters.`);
    return { id: query, built: buildScript(chapter, deps.paragraphs()) };
  };
  // The host's creditsScript and StartScript refusals, in the same words.
  const planCredits = (kind: CreditsKind): Planned => {
    const name = CREDITS_LABEL[kind].toLowerCase();
    const text = deps.creditsText(kind);
    if (text === undefined) throw new Error(`there is no ${name} template: add one in Settings > Credits`);
    if (tokenize(text).length === 0) throw new Error(`the ${name} text has no words to read`);
    return { id: `credits-${kind}`, built: buildCreditsScript(kind, text) };
  };

  // Replays the recorded read-through over words `from`..end, one block of `recording.tokens` words at a time at MOCK_READING_WORDS_PER_MINUTE, so a
  // session started at a word (a resume) never goes back before it. Each block is scheduled when the one before it ends. The recording's flags are
  // raised in the first block only, and only the last block reports the end of the chapter.
  const replay = (words: string[], from = 0) => {
    const total = words.length;
    const playBlock = (start: number, first: boolean) => {
      const count = Math.min(recording.tokens, total - start);
      const last = start + count >= total;
      const seconds = first && last ? Math.max(MIN_REPLAY_SECONDS, count * SECONDS_PER_WORD) : count * SECONDS_PER_WORD;
      const scale = (value: number) => start + Math.round((value / recording.tokens) * count);
      for (const [step, { t, event }] of recording.events.entries()) {
        const at = (t / recordingSeconds) * seconds;
        if (event.type === 'flag') {
          if (first) timers.push(setTimeout(() => emit(scaleFlag(event, scale)), at * 1000));
          continue;
        }
        const read = scale(event.read);
        const skipped: [number, number] | null = event.skipped ? [scale(event.skipped[0]), scale(event.skipped[1])] : null;
        const status = event.status === 'done' && !last ? 'listening' : event.status;
        const scaled: TeleprompterPosition = {
          ...event,
          read,
          committed: scale(event.committed),
          status,
          skipped: skipped && skipped[0] < skipped[1] ? skipped : null,
        };
        timers.push(
          setTimeout(() => {
            emit(levelAt(step));
            const heard = words.slice(Math.max(0, read - HEARD_WORDS), read);
            if (heard.length > 0) emit({ type: 'partial', segment: 0, words: heard.map((word) => ({ word, start: at, end: at })) });
            emit(scaled);
          }, at * 1000),
        );
      }
      if (!last) timers.push(setTimeout(() => playBlock(start + count, false), seconds * 1000));
    };
    if (from < total) playBlock(from, true);
  };

  // The flags a `flagged` session raised: the recorded ones (the recording's word numbers counted from the chapter's first
  // paragraph, which is where its 100 words were read), plus an extra, which the recorded session did not raise.
  let seededFlags: TeleprompterFlag[] = [];
  // What the confirmation pass of a `checked` session said about them (a `flag_check` each), heard after the flags.
  let seededVerdicts: TeleprompterFlagCheck[] = [];
  const seedState = async () => {
    await deps.ready;
    const chapter = deps.chapters()[0];
    if (!chapter || !deps.seed) return;
    const { script, words } = buildScript(chapter, deps.paragraphs());
    sessionWords = words;
    const firstParagraph = script.spans[1]?.start ?? 0;
    const atEnd = deps.seed === 'done' || deps.seed === 'ended';
    const raisesFlags = deps.seed === 'flagged' || deps.seed === 'checked';
    const into = raisesFlags ? FLAGGED_WORDS_INTO_TEXT : SEED_WORDS_INTO_TEXT;
    const read = atEnd ? script.tokens : Math.min(firstParagraph + into, script.tokens - 1);
    const status = deps.seed === 'ended' ? 'done' : deps.seed === 'flagged' || deps.seed === 'checked' ? 'listening' : deps.seed;
    state =
      deps.seed === 'ended'
        ? { phase: 'stopped', message: AUTO_STOPPED, engine: 'whisper', chapter: chapter.id, script, position: position(read, status) }
        : { phase: 'running', message: LISTENING, engine: 'whisper', chapter: chapter.id, script, position: position(read, status) };
    if (!raisesFlags) return;
    const recorded = recording.events.flatMap(({ event }) => (event.type === 'flag' ? [event] : []));
    const extra: TeleprompterFlag = { type: 'flag', id: recorded.length + 1, kind: 'extra', start: 55, end: 55, heard: 'um, so' };
    seededFlags = [...recorded, extra]
      .map((flag) => ({ ...flag, start: flag.start + firstParagraph, end: flag.end + firstParagraph }))
      .filter((flag) => flag.end <= read);
    if (deps.seed === 'checked' && seededFlags.length >= 2)
      seededVerdicts = [
        { type: 'flag_check', id: seededFlags[0]!.id, state: 'confirmed' },
        { type: 'flag_check', id: seededFlags[seededFlags.length - 1]!.id, state: 'cleared' },
      ];
  };

  return {
    teleprompterStart: async (options) => {
      const engine = options.engine ?? 'whisper';
      const needed = deps.assetRequired(engine);
      if (needed) return needed;
      if (!options.device.trim()) throw new Error('Choose a microphone.');
      await deps.ready;
      const { id, built } = options.credits ? planCredits(options.credits) : planChapter(options.chapter);
      cancelReplay();
      stopMeter();
      state = {
        phase: 'starting',
        message: 'Starting the teleprompter…',
        engine,
        chapter: id,
        paused: false,
        coldRead: Boolean(options.coldRead),
        script: null,
        position: null,
      };
      publish();
      const { script, words } = built;
      sessionWords = words;
      state = { ...state, phase: 'running', message: LISTENING };
      publish();
      emit(script);
      const from = clamp(options.startWord ?? 0, 0, words.length);
      if (from > 0) emit(position(from, 'listening'));
      replay(words, from);
      return { status: 'started' };
    },
    teleprompterStop: async () => {
      cancelReplay();
      if (state.phase === 'starting' || state.phase === 'running') {
        state = { ...state, phase: 'stopped', message: 'Stopped.', paused: false };
        publish();
      }
    },
    // The host's Pause (service.go): only a running session; the replay stops and a resume replays on from the current word.
    teleprompterPause: async (paused) => {
      if (state.phase !== 'running') throw new Error('no teleprompter session is running');
      if (Boolean(state.paused) === paused) return;
      cancelReplay();
      state = { ...state, paused, message: paused ? 'Paused.' : LISTENING };
      publish();
      if (!paused) replay(sessionWords, state.position?.read ?? 0);
    },
    teleprompterSeek: async (word) => {
      if (state.phase !== 'running') throw new Error('no teleprompter session is running');
      emit({ type: 'position', read: word, committed: word, status: 'listening', jump: 'restart', skipped: null });
    },
    teleprompterSaveFlags: createFlagStore(deps),
    teleprompterState: async () => {
      // Concurrent first callers (React StrictMode mounts twice) must share one seeding.
      if (deps.seed) await (seeding ??= seedState());
      return clone();
    },
    teleprompterDevices: async () => ({ devices: deps.devices.map((device) => ({ ...device })), error: null }),
    teleprompterRoomTone: async () =>
      deps.roomTone === undefined
        ? { db: null, measuredAt: null, seconds: null }
        : { db: deps.roomTone, measuredAt: new Date(Date.now() - 60_000).toISOString(), seconds: 20 },
    // The host's meter (meter.go): refused while a session runs, one level straight away (no timer, so a capture is still),
    // then `meter_stopped` when it is stopped or replaced.
    teleprompterMeterStart: async (device) => {
      if (!device.trim()) throw new Error('choose a microphone');
      if (state.phase === 'starting' || state.phase === 'running' || state.phase === 'stopping')
        throw new Error('the reading session is using the microphone; its level shows in the bar');
      stopMeter();
      metering = true;
      emit(levelAt(0));
    },
    teleprompterMeterStop: async () => stopMeter(),
    teleprompterReaperInput: async () =>
      mockReaperInput(
        deps.reaperInput ?? 'matched',
        deps.devices.map((device) => device.name),
      ),
    readAloudReaperState: async (chapterId) => {
      await deps.ready;
      const target = recordTarget(chapterId);
      if (!target) throw new Error('that chapter is not part of the current manuscript');
      // A take on the chapter's armed lane (the seed `ready`: its track is the one armed) is one the Booth follows; any other arming is "elsewhere".
      if (deps.dawRecording?.()) return mockRecordingState(seedFor(chapterId), target.title);
      return mockReaperState(seedFor(chapterId), target.title);
    },
    readAloudRecordStart: async (chapterId) => {
      await deps.ready;
      const target = recordTarget(chapterId);
      if (!target) throw new Error('that chapter is not part of the current manuscript');
      // The host refuses before anything starts: the seed's refusal comes first, so the mock DAW never starts a take the answer then refuses.
      const answer = mockReadAloudRecording(seedFor(chapterId), 'start', target.title);
      if (answer.outcome === 'refused') return answer;
      const gate = deps.dawRecord?.('start');
      if (gate) return { outcome: 'refused', reason: gate.reason === 'unavailable' ? 'failed' : gate.reason, message: gate.message };
      return answer;
    },
    // The mock keeps no last stop, so a start from the end is a plain one.
    readAloudRecordStartAtEnd: async (chapterId) => {
      await deps.ready;
      const target = recordTarget(chapterId);
      if (!target) throw new Error('that chapter is not part of the current manuscript');
      // The host refuses before anything starts: the seed's refusal comes first, so the mock DAW never starts a take the answer then refuses.
      const answer = mockReadAloudRecording(seedFor(chapterId), 'start', target.title);
      if (answer.outcome === 'refused') return answer;
      const gate = deps.dawRecord?.('start');
      if (gate) return { outcome: 'refused', reason: gate.reason === 'unavailable' ? 'failed' : gate.reason, message: gate.message };
      return answer;
    },
    // ReadAloudRecordStartAt checks the time before anything else, then answers as a start does, from the punch.
    readAloudRecordStartAt: async (chapterId, at) => {
      await deps.ready;
      if (!Number.isFinite(at) || at < 0) return { outcome: 'refused', reason: 'bad_time', message: DAW_ANSWERS.recordBadTime };
      const target = recordTarget(chapterId);
      if (!target) throw new Error('that chapter is not part of the current manuscript');
      const started = mockReadAloudRecording(seedFor(chapterId), 'start', target.title);
      if (started.outcome === 'refused') return started;
      const gate = deps.dawRecord?.('start');
      if (gate) return { outcome: 'refused', reason: gate.reason === 'unavailable' ? 'failed' : gate.reason, message: gate.message };
      return started.outcome === 'started' ? { ...started, position: at, message: recordingFromAnswer(at) } : started;
    },
    readAloudRecordStop: async () => {
      await deps.ready;
      const gate = deps.dawRecord?.('stop');
      if (gate) return { outcome: 'refused', reason: gate.reason === 'unavailable' ? 'failed' : gate.reason, message: gate.message };
      const stopped = mockReadAloudRecording(deps.reaper ?? 'ready', 'stop', '');
      if (stopped.outcome !== 'refused') tookATake = true;
      return stopped;
    },
    readAloudRecordStopDawTake: async () => {
      await deps.ready;
      const gate = deps.dawRecord?.('stopAny');
      if (gate) return { outcome: 'refused', reason: gate.reason === 'unavailable' ? 'failed' : gate.reason, message: gate.message };
      const stopped = mockReadAloudRecording(deps.reaper ?? 'ready', 'stop', '');
      if (stopped.outcome !== 'refused') tookATake = true;
      return stopped;
    },
    teleprompterLocate: async (chapterId, options) => {
      await deps.ready;
      if (deps.resume === 'error') throw new Error('The app could not read Alice.rpp: the file is locked by another program.');
      const match = seedTrackMatch(deps.trackMatch(chapterId), deps.resume);
      const chapter = findChapter(chapterId);
      if (!chapter) throw new Error('that chapter is not part of the current manuscript');
      const script = buildScript(chapter, deps.paragraphs());
      const result = mockLocate(match, deps.tracksProject, script, options?.trackGuid, whisperModelRequired(deps.assetRequired('whisper')));
      const answer = withMockVerdict(seedLocateResult(result, deps.resume), deps.resume, chapterId, script);
      // A take since the mock's recording was made leaves its end unknown here: the host would listen to the new audio, and the mock cannot, so it
      // answers no place rather than the old one.
      if (tookATake && 'verdict' in answer)
        return structuredClone({ ...answer, recordedEnd: null, located: null, verdict: { ...answer.verdict, kind: 'none' as const, daw: null, start: null } });
      return structuredClone(answer);
    },
    subscribeTeleprompterEvent: (onEvent) => {
      eventSubscribers.add(onEvent);
      // A view that opens on a `flagged` session hears the flags it raised so far, as it would have while listening.
      if (deps.seed === 'flagged' || deps.seed === 'checked')
        void (seeding ??= seedState()).then(() => {
          if (!eventSubscribers.has(onEvent)) return;
          seededFlags.forEach((flag) => onEvent({ ...flag }));
          seededVerdicts.forEach((verdict) => onEvent({ ...verdict }));
        });
      return () => eventSubscribers.delete(onEvent);
    },
    subscribeTeleprompterState: (onState) => {
      stateSubscribers.add(onState);
      return () => stateSubscribers.delete(onState);
    },
    // The mock has no live REAPER to follow (resumefollow.go): it answers as the host does with track state off,
    // or with no track for the chapter, and never pushes teleprompter_resume_follow. The prompt still goes away on the DAW
    // mock's transport (subscribeDawTransport), which it also listens to.
    teleprompterResumeFollow: async (chapterId, trackGuid) => {
      await deps.ready;
      if (!findChapter(chapterId)) throw new Error('that chapter is not part of the current manuscript');
      const match = seedTrackMatch(deps.trackMatch(chapterId), deps.resume);
      const tracked = trackGuid ? deps.tracksProject.tracks.some((track) => track.guid === trackGuid) : match.track !== null;
      if (trackGuid && !tracked) throw new Error('that track is not in the selected REAPER project');
      return { following: false, reason: tracked ? 'unavailable' : 'no_track' };
    },
    teleprompterResumeUnfollow: async () => ({ following: false }),
    subscribeTeleprompterResumeFollow: () => () => undefined,
  };
}

/** A locate only ever runs Whisper, and its answer carries no engine (`TeleprompterModelRequired`). */
function whisperModelRequired(required: Extract<TeleprompterStartResult, { status: 'asset_required' }> | undefined): TeleprompterModelRequired | undefined {
  if (!required) return undefined;
  const { status, model, installState, downloadSize, diskSize, installPath } = required;
  return { status, model, installState, downloadSize, diskSize, installPath };
}
