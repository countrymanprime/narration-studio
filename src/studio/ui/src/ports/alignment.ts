import type { CoverageReason } from '../api/contracts/coverage';
import type { WorkspaceAlignmentResult, WorkspaceWordTiming } from '../api/contracts/workspace';
import type { WorkspaceSnapRefusal, WorkspaceSnapResult } from '../api/contracts/workspaceSnap';
import { mockSnapTime } from '../api/workspaceSnapMock';
import type { NarrationApi } from '../types';

// The alignment port: what the recording sounds like, word by word, read from the chapter's stored alignment
// It never runs an alignment or a check: a chapter with nothing transcribed answers null with the reason.
// The page asks this for words and never knows the recogniser; a later source replaces the adapter and no caller changes.
// `snap` moves a cut point to the nearest zero crossing within 2 ms, computed by the host from the item's audio.

/** The id of the chapter's heading paragraph (its title and subtitle): the page puts it before the first paragraph, and the heading words the
 * check heard belong to it. */
export const HEADING_PARAGRAPH = 'heading';

/** The paragraph a token belongs to: its own, the heading for a heading token (the sidecar sends those with no paragraph), or none. */
export function tokenParagraph(token: Pick<WorkspaceAlignmentResult['tokens'][number], 'p' | 'status'>): string | undefined {
  return token.p ?? (token.status === 'heading' ? HEADING_PARAGRAPH : undefined);
}

/** One word heard, in seconds of its item's source. A word of the script carries its paragraph and ordinal (a heading word, the heading's); an added
 * word (said, not in the script) carries neither, and `timing` says how its times were found. */
export interface HeardWord {
  text: string;
  /** The script word this is, absent for an added word. */
  paragraphId?: string;
  ordinal?: number;
  /** For a word heard as a script token: that token's index, which the DAW is asked to cut it by when the page sets it apart from its word. */
  token?: number;
  /** The manifest item the word was heard on (WorkspaceItem.index). */
  item: number;
  off0: number;
  off1: number;
  /** 0 to 1, or null with `confReason` while the recogniser gives no word scores. */
  conf: number | null;
  confReason?: string;
  /** Said, but not in the script. */
  added?: true;
  /** For an added word only: spread between its run's ends, or unplaced (at its start, no duration). */
  timing?: WorkspaceWordTiming;
  /** For an added word with a place in its audio: its index among the alignment's added words, which the DAW is asked to cut it by. */
  said?: number;
  /** For an added word of a run that says the script again (a second take, issue #2251 item 30): which side of the run
   * the words it repeats are on. A run that repeats the next words (a restart) is placed just before them. */
  repeats?: 'previous' | 'next';
  /** Which of the check's runs of extra words an added word is from. */
  checkRun?: number;
}

interface Heard {
  engine: { id: string; name: string };
  /** In reading order. */
  words: HeardWord[];
}

/** What was heard, or null with why nothing was. */
export type HeardAnswer = { heard: Heard } | { heard: null; reason: string; reasons: CoverageReason[] };

/** A cut point on the nearest zero crossing, or left where it was with why. `time` is in seconds of the item's source;
 * `moved` is `time` minus the asked time (within 2 ms; 0 when it stayed). */
type SnapResult = { time: number; moved: number } & ({ snapped: true } | { snapped: false; reason: WorkspaceSnapRefusal; message: string });

export interface AlignmentPort {
  heard(chapterId: string): Promise<HeardAnswer>;
  /** `sourceTime` (seconds of `itemGuid`'s source) moved to the nearest zero crossing within 2 ms. */
  snap(chapterId: string, itemGuid: string, sourceTime: number): Promise<SnapResult>;
}

/** The `NarrationApi` methods the host adapter calls. */
export type AlignmentHostApi = Pick<NarrationApi, 'workspaceAlignment' | 'workspaceSnap'>;

/** The port's answer for a WorkspaceSnap result. */
function snapFrom(result: WorkspaceSnapResult): SnapResult {
  if (result.outcome === 'refused') return { snapped: false, time: result.time, moved: 0, reason: result.reason, message: result.message };
  return { snapped: true, time: result.time, moved: result.moved };
}

const NEVER = 'Nothing has been transcribed yet: run the check on this chapter.';
const ALIGN_AGAIN = 'The check ran before words were aligned: align the chapter again to read what was heard.';

/** The heard words of a stored alignment, or null with the reason; a pure function of the binding's answer. */
function heardFrom(result: WorkspaceAlignmentResult): HeardAnswer {
  const reasons = result.reasons;
  if (result.state === 'never') return { heard: null, reason: NEVER, reasons };
  if (result.needsAlignAgain) return { heard: null, reason: ALIGN_AGAIN, reasons };
  // A payload from before src/studio/desktop/internal/coverage/workspace.go names no engine: its words cannot say who heard them.
  if (!result.engine) return { heard: null, reason: NEVER, reasons };
  const after = new Map<number, HeardWord[]>();
  const before = new Map<number, HeardWord[]>();
  const leading: HeardWord[] = [];
  let said = 0;
  for (const [checkRun, extra] of result.extras.entries()) {
    const repeat = extra.repeatOf;
    // A run repeats the words before it when they end where it was heard, and restarts the words after it when they come
    // later in the text. One that reads text from further back again (a retake after the last audio, #5114) stays where it
    // was heard until Editing shows it.
    const heardAfter = extra.afterToken;
    const repeats = !repeat
      ? undefined
      : heardAfter !== undefined && repeat.end - 1 === heardAfter
        ? 'previous'
        : heardAfter === undefined || repeat.start > heardAfter
          ? 'next'
          : undefined;
    const words: HeardWord[] = (extra.words ?? []).map((word, at) => ({
      text: word.text,
      item: word.item,
      off0: word.start,
      off1: word.end,
      conf: word.conf,
      ...(word.confReason !== undefined ? { confReason: word.confReason } : {}),
      added: true,
      checkRun,
      timing: word.timing,
      ...(word.timing === 'unplaced' ? {} : { said: said + at }),
      ...(repeats ? { repeats } : {}),
    }));
    said += words.length;
    if (repeat && repeats === 'next') before.set(repeat.start, [...(before.get(repeat.start) ?? []), ...words]);
    else if (extra.afterToken === undefined) leading.push(...words);
    else after.set(extra.afterToken, [...(after.get(extra.afterToken) ?? []), ...words]);
  }
  const words = [...leading];
  for (const token of result.tokens) {
    words.push(...(before.get(token.i) ?? []));
    if (token.item !== undefined && token.start !== undefined && token.end !== undefined) {
      words.push({
        text: token.heard ?? token.text,
        ...(tokenParagraph(token) !== undefined ? { paragraphId: tokenParagraph(token), ordinal: token.w } : {}),
        item: token.item,
        token: token.i,
        off0: token.start,
        off1: token.end,
        conf: token.conf ?? null,
        ...(token.confReason !== undefined ? { confReason: token.confReason } : {}),
      });
    }
    words.push(...(after.get(token.i) ?? []));
  }
  return { heard: { engine: result.engine, words } };
}

/** Reads `workspaceAlignment` and `workspaceSnap`. */
export function createHostAlignment(api: AlignmentHostApi): AlignmentPort {
  return {
    heard: async (chapterId) => heardFrom(await api.workspaceAlignment(chapterId)),
    snap: async (chapterId, itemGuid, sourceTime) => snapFrom(await api.workspaceSnap(chapterId, itemGuid, sourceTime)),
  };
}

const MOCK_ENGINE = { id: 'whisper:small', name: 'small' };
const NO_SCORE = { conf: null, confReason: 'no_word_scores' } as const;

/** The mock's sample chapter: words read, a misread ("begging"), a word not read (absent: "very") and an added "um". */
const SAMPLE_WORDS: HeardWord[] = [
  { text: 'Alice', paragraphId: 'p-000001', ordinal: 0, item: 0, off0: 5.0, off1: 5.3, ...NO_SCORE },
  { text: 'was', paragraphId: 'p-000001', ordinal: 1, item: 0, off0: 5.3, off1: 5.5, ...NO_SCORE },
  { text: 'begging', paragraphId: 'p-000001', ordinal: 2, item: 0, off0: 5.5, off1: 6.0, ...NO_SCORE },
  { text: 'um', item: 0, off0: 6.0, off1: 6.2, ...NO_SCORE, added: true, timing: 'spread' },
  { text: 'to', paragraphId: 'p-000001', ordinal: 3, item: 0, off0: 6.2, off1: 6.3, ...NO_SCORE },
  { text: 'get', paragraphId: 'p-000001', ordinal: 4, item: 0, off0: 6.3, off1: 6.5, ...NO_SCORE },
  { text: 'tired.', paragraphId: 'p-000001', ordinal: 6, item: 1, off0: 0.3, off1: 0.6, ...NO_SCORE },
];

export type MockAlignmentOptions = {
  /** Nothing has been transcribed for any chapter. */
  none?: boolean;
  /** Chapters that answer null (never checked, or checked before words were aligned). */
  untranscribed?: readonly string[];
  /** The words every other chapter answers. */
  words?: readonly HeardWord[];
};

/** The mock: answers the sample words for any chapter not listed as untranscribed, and snaps a cut by a stable offset
 * within 2 ms (no audio). It never runs anything. */
export function createMockAlignment(options: MockAlignmentOptions = {}): AlignmentPort {
  const { none = false, untranscribed = [], words = SAMPLE_WORDS } = options;
  return {
    heard: (chapterId) =>
      Promise.resolve(
        none || untranscribed.includes(chapterId)
          ? { heard: null, reason: NEVER, reasons: [] }
          : { heard: { engine: { ...MOCK_ENGINE }, words: words.map((word) => ({ ...word })) } },
      ),
    snap: (_chapterId, _itemGuid, sourceTime) => {
      const time = mockSnapTime(sourceTime);
      return Promise.resolve({ snapped: true, time, moved: time - sourceTime });
    },
  };
}
