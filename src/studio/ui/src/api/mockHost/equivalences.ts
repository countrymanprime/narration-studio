// The mock host (mockApi.ts): the words treated as the same, as src/studio/desktop/internal/transcript/equivalences.go answers them.
import type { Finding } from '../../types';
import type { EquivalenceAdded, SameWordPair, TranscriptApi } from '../contracts/transcript';
import { equivalencePair } from '../equivalenceWords';

const NOT_ONE_WORD = 'Only a note where one word was read as one or two other words can be treated as the same word in later checks.';

type Methods =
  'transcriptAddEquivalence' | 'transcriptEquivalences' | 'transcriptAddEquivalenceWords' | 'transcriptRemoveEquivalence' | 'transcriptUndoEquivalence';

const words = (pair: SameWordPair): string[] => [pair.written, ...pair.heard].map((word) => word.toLowerCase());
const sameGroup = (a: SameWordPair, b: SameWordPair): boolean => words(a).join('\n') === words(b).join('\n');

/**
 * The list, the add (of a note's words, or of typed ones), the removal and their Undo. A pair a group already holds (either order, any
 * case) is not added again; a pair the host cannot write (`equivalencePair`), a note that is not a one-word Transcript Compare misread, or
 * an id that names none, is refused in the host's words. `get` reads a note by its finding id.
 */
export function createEquivalenceMock(get: (id: string) => Promise<Finding>): Pick<TranscriptApi, Methods> {
  let groups: SameWordPair[] = [];
  const changes = new Map<string, () => void>();
  let last = 0;
  const remember = (undo: () => void): string => {
    const id = String(++last);
    changes.set(id, undo);
    return id;
  };

  const add = (written: string, heard: string): EquivalenceAdded => {
    const holds = (group: SameWordPair) => words(group).includes(written.toLowerCase()) && words(group).includes(heard.toLowerCase());
    if (groups.some(holds)) return { added: false, written, heard, change: '' };
    // The host refuses a pair its comparison would still flag; these are the two kinds a narrator can type.
    if (!/[a-z0-9]/i.test(written)) throw new Error(`Checks cannot compare ${written}, so a pair for it would do nothing.`);
    if (written.includes('-') && heard.includes(' '))
      throw new Error(`Checks would still flag ${written} heard as ${heard}, so nothing was added. Add only the part that was heard wrong, as one word.`);
    const pair = { written, heard: [heard] };
    groups = [...groups, pair];
    return {
      added: true,
      written,
      heard,
      change: remember(() => {
        groups = groups.filter((group) => group !== pair);
      }),
    };
  };

  return {
    transcriptAddEquivalence: async (id) => {
      let finding: Finding;
      try {
        finding = await get(id);
      } catch {
        // The host refuses an id that names no note in the same words as any other note it cannot add.
        throw new Error(NOT_ONE_WORD);
      }
      const doc = finding.manuscript?.expected ?? '';
      const audio = finding.manuscript?.recorded ?? '';
      if (
        finding.analyzer !== 'transcript-compare' ||
        finding.category !== 'transcript_discrepancy' ||
        finding.evidence?.kind !== 'MISREAD' ||
        !equivalencePair(doc, audio)
      )
        throw new Error(NOT_ONE_WORD);
      return add(doc, audio);
    },
    transcriptEquivalences: async () =>
      groups
        .map((group) => ({ written: group.written, heard: [...group.heard] }))
        .sort((a, b) => a.written.toLowerCase().localeCompare(b.written.toLowerCase())),
    transcriptAddEquivalenceWords: async (written, heard) => {
      const doc = written.trim();
      const audio = heard.trim().split(/\s+/).join(' ');
      if (/[,#]/.test(doc + audio)) throw new Error(`${doc} = ${audio} cannot be written to the equivalences file: a word there cannot hold a comma or #.`);
      if (doc && doc.toLowerCase() === audio.toLowerCase()) throw new Error(`${doc} and ${audio} differ only in case, which later checks already ignore.`);
      if (!equivalencePair(doc, audio)) throw new Error('Type one word for Script, and one or two words for Heard as.');
      return add(doc, audio);
    },
    transcriptRemoveEquivalence: async (pair) => {
      const removed = groups.filter((group) => sameGroup(group, pair));
      if (removed.length === 0) return { removed: false, change: '' };
      groups = groups.filter((group) => !removed.includes(group));
      return {
        removed: true,
        change: remember(() => {
          groups = [...groups, ...removed.filter((old) => !groups.some((group) => sameGroup(group, old)))];
        }),
      };
    },
    transcriptUndoEquivalence: async (change) => {
      const undo = changes.get(change);
      if (!undo) throw new Error('That change to the words treated as the same can no longer be undone.');
      changes.delete(change);
      undo();
    },
  };
}
