import type { WorkspaceAlignmentResult } from '../../../api/contracts/workspace';
import type { HeardAnswer, HeardWord } from '../../../ports/alignment';
import type { ChapterRead } from './chapterSource';

// A two-line chapter as the recording check hears it, for the tests of a line said twice.

export const script = (pid: string, words: string, at: number, from = 0): HeardWord[] =>
  words.split(' ').map((text, k) => ({ text, paragraphId: pid, ordinal: from + k, item: 0, off0: at + k * 0.5, off1: at + k * 0.5 + 0.4, conf: 1 }));
export const added = (words: string, at: number, repeats?: HeardWord['repeats']): HeardWord[] =>
  words.split(' ').map((text, k) => ({ text, item: 0, off0: at + k * 0.5, off1: at + k * 0.5 + 0.4, conf: 1, added: true, ...(repeats ? { repeats } : {}) }));

const workspace: WorkspaceAlignmentResult = {
  chapterId: 'c-1',
  state: 'current',
  reasons: [],
  needsAlignAgain: false,
  paragraphs: [
    { id: 'p-1', text: 'Alice was beginning to get very tired.' },
    { id: 'p-2', text: 'So she was considering in her own mind.' },
  ],
  tokens: [],
  extras: [],
  items: [],
  engine: { id: 'whisper:small', name: 'small' },
};
export const readOf = (words: HeardWord[]): ChapterRead => {
  const answer: HeardAnswer = { heard: { engine: { id: 'whisper:small', name: 'small' }, words } };
  return { workspace, answer, cuts: [], effects: [], accepted: [], items: [], itemsRead: { kind: 'known' }, place: 'track', audio: { kind: 'ready' } };
};

export const LINES = { 'p-1': 'Alice was beginning to get very tired.', 'p-2': 'So she was considering in her own mind.' } as const;
export const P1 = script('p-1', LINES['p-1'], 1);
export const p2At = (at: number): HeardWord[] => script('p-2', LINES['p-2'], at);

/** Both lines, then each read again after the last audio (#5114), in `order`: one run of the check each. The last line's says "previous". */
export function twoRetakes(order: readonly (keyof typeof LINES)[]): ChapterRead {
  const runs = order.flatMap((pid, checkRun) =>
    added(LINES[pid], 12 + checkRun * 5, pid === 'p-2' ? 'previous' : undefined).map((word) => ({ ...word, checkRun })),
  );
  return readOf([...P1, ...p2At(8), ...runs]);
}
