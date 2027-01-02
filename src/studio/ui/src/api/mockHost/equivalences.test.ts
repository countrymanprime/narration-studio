// The mock's words treated as the same answer as src/studio/desktop/internal/transcript/equivalences.go does (#2736, #2808).
import { describe, expect, it } from 'vitest';
import { inspectorFinding } from '../../components/proof/inspector/testFinding';
import type { Finding } from '../../types';
import { createEquivalenceMock } from './equivalences';

const note = (expected: string, recorded: string): Finding => inspectorFinding({ id: 'n1', manuscript: { expected, recorded }, evidence: { kind: 'MISREAD' } });
const mockFor = (finding: Finding) =>
  createEquivalenceMock(async (id) => {
    if (id !== finding.id) throw new Error('This note is no longer in the project.');
    return finding;
  });
const REFUSAL = 'Only a note where one word was read as one or two other words can be treated as the same word in later checks.';

describe('the mock equivalence add', () => {
  it('adds a pair once, then says it is already there in either order or case', async () => {
    const mock = mockFor(note('Dinah', 'Dina'));
    await expect(mock.transcriptAddEquivalence('n1')).resolves.toMatchObject({ added: true, written: 'Dinah', heard: 'Dina' });
    await expect(mock.transcriptAddEquivalence('n1')).resolves.toMatchObject({ added: false, change: '' });
    await expect(mock.transcriptAddEquivalenceWords('DINA', ' dinah ')).resolves.toMatchObject({ added: false });
  });

  it('refuses an id that names no note in the words the host uses', async () => {
    await expect(mockFor(note('Dinah', 'Dina')).transcriptAddEquivalence('gone')).rejects.toThrow(REFUSAL);
  });

  // qa B2 and B4 on #2807: the words the host refuses, refused here too, so the mock and the host never disagree.
  it.each([
    ['a comma', 'a,b', 'ab'],
    ['a #', 'ab', 'a#b'],
    ['a no-break space', 'x\u00a0y', 'xy'],
    ['a next-line control', 'x\u0085y', 'xy'],
    ['a byte-order mark', '\ufeffDinah', 'Dina'],
    ['the same word in another case', 'Dinah', 'dinah'],
  ])('refuses %s as the host does', async (_name, expected, recorded) => {
    await expect(mockFor(note(expected, recorded)).transcriptAddEquivalence('n1')).rejects.toThrow(REFUSAL);
  });
});

describe('the mock list, removal and Undo', () => {
  const mock = () => mockFor(note('Dinah', 'Dina'));

  it("lists typed pairs in the script word's order, removes one group and puts it back", async () => {
    const api = mock();
    await api.transcriptAddEquivalenceWords('mad', 'made');
    await api.transcriptAddEquivalenceWords(' dormouse ', 'door   mouse');
    const pairs = await api.transcriptEquivalences();
    expect(pairs).toEqual([
      { written: 'dormouse', heard: ['door mouse'] },
      { written: 'mad', heard: ['made'] },
    ]);
    const removed = await api.transcriptRemoveEquivalence(pairs[1]!);
    expect(await api.transcriptEquivalences()).toHaveLength(1);
    await expect(api.transcriptRemoveEquivalence(pairs[1]!)).resolves.toEqual({ removed: false, change: '' });
    await api.transcriptUndoEquivalence(removed.change);
    expect(await api.transcriptEquivalences()).toEqual(pairs);
    await expect(api.transcriptUndoEquivalence(removed.change)).rejects.toThrow('can no longer be undone');
  });

  it('takes back an add', async () => {
    const api = mock();
    const added = await api.transcriptAddEquivalenceWords('mad', 'made');
    await api.transcriptUndoEquivalence(added.change);
    expect(await api.transcriptEquivalences()).toEqual([]);
  });

  it.each([
    ['a comma', 'a,b', 'ab', 'comma or #'],
    ['the same word in another case', 'Mad', 'mad', 'differ only in case'],
    ['three heard words', 'a', 'b c d', 'Type one word'],
    ['nothing typed', '', 'x', 'Type one word'],
    ['a hyphenated word heard as two', 'Jean-Luc', 'John Luke', 'would still flag'],
    ['a word with no letter or digit', '—', 'dash', 'cannot compare'],
  ])('refuses %s', async (_name, written, heard, why) => {
    await expect(mock().transcriptAddEquivalenceWords(written, heard)).rejects.toThrow(why);
  });
});
