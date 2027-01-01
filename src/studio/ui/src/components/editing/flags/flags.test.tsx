// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { TooltipProvider } from '../../primitives/Tooltip';
import { overlay } from '../../../overlay/overlayService';
import { createJournal, type Journal } from '../../../studio/journal/createJournal';
import { flagged, type ChapterDoc, type DocItem } from '../model';
import { docOf } from '../page/chapterSource';
import { LINES, twoRetakes } from '../page/repeatFixtures';
import { marksDoc } from '../script/scriptFixtures';
import { FlagCard, type FlagCardProps } from './FlagCard';
import { Legend } from './Legend';
import { registerFlagAction } from './flagActions';
import { useAcceptWords } from './useAcceptWords';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SCORED = { conf: 0.5 } as const;
const doc = marksDoc();
const firstOf = (d: ChapterDoc, kind: 'extra' | 'miss' | 'mis' | 'low'): DocItem => flagged(d, kind)[0];

/** The same chapter with a second read of p-2's first words, which the duplicate finder (#1277) will mark. */
const dupDoc = (): ChapterDoc => {
  const d = marksDoc();
  const para = d.paras[1];
  para.items.slice(0, 2).forEach((i) => {
    i.dup = true;
  });
  return d;
};

function card(over: Partial<FlagCardProps> & { flag: string }, d: ChapterDoc = doc, api = createMockApi()) {
  const key = over.flag.startsWith('dup:') ? over.flag.slice(4) : (d.items[d.index.get(over.flag) ?? 0]?.pid ?? '');
  const dp = d.paras.find((p) => p.p.id === key) ?? d.paras[0];
  const props: FlagCardProps = { doc: d, dp, chapterId: 'c1', score: SCORED, hear: vi.fn(), accept: vi.fn(), onClose: vi.fn(), ...over };
  const daw = createMockDawClient(DAW_SETUPS.reaper, { chapterIds: [], candidateIds: [], findingIds: ['linked'] });
  // The card's Add marker reads the chapter's notes and the DAW's capabilities (#2830).
  render(
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw }}>
        <TooltipProvider>
          <FlagCard {...props} />
        </TooltipProvider>
      </PortOverrides>
    </ApiProvider>,
  );
  return { ...props, daw, api };
}
/** The card's buttons by their text; the Add marker icon button has none, so it is the empty entry that ends a row. */
const buttons = (): string[] => screen.getAllByRole('button').map((b) => b.textContent?.trim() ?? '');

describe('one card per kind, with the mock’s answers', () => {
  it.each([
    ['mis', 'Misread', ['Hear the word', 'It is right, accept', 'Mark for pickup', '']],
    ['miss', 'Not read', ['It is right, accept', 'Mark for pickup', '']],
    ['low', 'Low confidence', ['Hear the word', 'It is right, accept', 'Mark for pickup', '']],
    ['extra', 'Not in the script', ['Hear it', 'Keep this addition', 'Delete words and audio…', '']],
  ] as const)('%s', (kind, pill, labels) => {
    card({ flag: firstOf(doc, kind).key });
    const note = screen.getByRole('note');
    expect(within(note).getByText(pill)).toBeTruthy();
    expect(buttons()).toEqual(labels);
  });

  it('read twice', () => {
    card({ flag: 'dup:p-2' }, dupDoc());
    expect(within(screen.getByRole('note')).getByText('Read twice')).toBeTruthy();
    expect(buttons()).toEqual(['Stack as 2 takes', 'Hear both reads', 'Leave in place', 'Delete second read…']);
  });

  // Issue #2251 item 30: on the live page a line has no take of its own, and the card names the recording instead.
  it('read twice on a line with no take says the recording reads it twice', () => {
    const d = dupDoc();
    d.paras[1].take = undefined;
    card({ flag: 'dup:p-2' }, d);
    expect(within(screen.getByRole('note')).getByText(/^The recording reads the line twice\./)).toBeTruthy();
  });

  it('Hear both reads plays the second read with as long again either side, inside the line, so both reads are heard', () => {
    const d = dupDoc();
    const run = d.paras[1].items.filter((i) => i.dup);
    const props = card({ flag: 'dup:p-2' }, d);
    fireEvent.click(screen.getByRole('button', { name: /Hear both reads/ }));
    const [a, b] = [run[0].t0 ?? 0, run[run.length - 1].t1 ?? 0];
    const [start, end] = [Math.max(d.paras[1].start ?? 0, a - (b - a) - 0.3), Math.min(d.paras[1].end ?? b, b + (b - a) + 0.3)];
    expect(props.hear).toHaveBeenCalledWith(start, end);
  });

  it('Hear both reads is disabled with the reason when there is no audio', () => {
    card({ flag: 'dup:p-2', hear: null }, dupDoc());
    const b = screen.getByRole('button', { name: /Hear both reads/ }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('title')).toBe('There is no audio for this chapter to play.');
  });
});

describe('looking changes nothing', () => {
  it('opens and closes without touching the host or the journal', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'editingAccept');
    const { unmount } = render(
      <ApiProvider api={api}>
        <FlagCard doc={doc} chapterId="c1" dp={doc.paras[0]} flag={firstOf(doc, 'mis').key} score={SCORED} hear={null} accept={vi.fn()} onClose={vi.fn()} />
      </ApiProvider>,
    );
    unmount();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('a misread shows what was heard and how sure', () => {
  it('names both words and a percentage when the port gave a number', () => {
    const it = firstOf(doc, 'mis');
    card({ flag: it.key, score: { conf: 0.82 } });
    expect(screen.getByText(/Heard “sitter”, the script says “sister”/)).toBeTruthy();
    expect(screen.getByText(/82%/)).toBeTruthy();
  });

  it('says Not scored with the reason, never a figure, when conf is null', () => {
    card({ flag: firstOf(doc, 'mis').key, score: { conf: null, reason: 'no_word_scores' } });
    const note = screen.getByRole('note');
    expect(within(note).getByText(/Not scored/)).toBeTruthy();
    expect(note.textContent).not.toMatch(/\d+%/);
  });
});

describe('accepting records the words and Undo puts the flag back', () => {
  function Harness({
    journal,
    chapterId,
    keys,
    api,
    onChange,
    of = doc,
  }: {
    of?: ChapterDoc;
    journal: Journal;
    chapterId: string;
    keys: string[];
    api: ReturnType<typeof createMockApi>;
    onChange?: () => void;
  }) {
    return (
      <ApiProvider api={api}>
        <Inner journal={journal} chapterId={chapterId} keys={keys} onChange={onChange} of={of} />
      </ApiProvider>
    );
  }
  function Inner({ journal, chapterId, keys, onChange, of }: { journal: Journal; chapterId: string; keys: string[]; onChange?: () => void; of: ChapterDoc }) {
    const accept = useAcceptWords({ journal, chapterId, doc: of, onChange });
    return <button onClick={() => void accept(keys)}>go</button>;
  }

  // #4559: an added word goes to the host by what was heard and where, never by its `xN` as a script word.
  it.each([
    ['its place among the added words', { said: 2 }, { index: 2 }],
    ['the token it was heard as', { token: 9 }, { token: 9 }],
  ])('sends an added word apart from the script keys, with %s', async (_name, src, sent) => {
    const of = marksDoc();
    const um = firstOf(of, 'extra');
    um.src = { item: 0, start: 1, ...src };
    const api = createMockApi();
    const accept = vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: [um.key] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    render(<Harness journal={journal} chapterId="c1" keys={[um.key]} api={api} of={of} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(accept).toHaveBeenCalledWith('c1', [], [{ key: um.key, text: um.text, ...sent }]));
  });

  // The host may keep an added word under another N than the page asked with: Undo takes back the one it answered.
  it('Undo takes back the keys the host says it recorded', async () => {
    const of = marksDoc();
    const um = firstOf(of, 'extra');
    um.src = { item: 0, start: 1, said: 0 };
    const api = createMockApi();
    const recorded = `${um.pid}:x7`;
    vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: [recorded] });
    const unaccept = vi.spyOn(api, 'editingUnaccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: [recorded] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    render(<Harness journal={journal} chapterId="c1" keys={[um.key]} api={api} of={of} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    await act(async () => void (await toastUndo.mock.calls[0][1]()));
    expect(unaccept).toHaveBeenCalledWith('c1', [recorded]);
  });

  it('writes through the port as one journalled command and offers Undo', async () => {
    const api = createMockApi();
    const accept = vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: ['p-1:7'] });
    const unaccept = vi.spyOn(api, 'editingUnaccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: ['p-1:7'] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    render(<Harness journal={journal} chapterId="c1" keys={['p-1:7']} api={api} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Not flagged any more.', expect.any(Function), { entry: expect.any(Number) }));
    expect(accept).toHaveBeenCalledWith('c1', ['p-1:7'], []);
    expect((await journal.entries()).length).toBe(1);
    const undo = toastUndo.mock.calls[0][1];
    await act(async () => {
      expect((await undo()).ok).toBe(true);
    });
    expect(unaccept).toHaveBeenCalledWith('c1', ['p-1:7']);
  });

  // Designer's review of #4566: Undo by key goes straight to the journal, and the page must still read the list again.
  it('the page reads the list again when the entry is undone by key', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: ['p-1:7'] });
    vi.spyOn(api, 'editingUnaccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: ['p-1:7'] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const changed = vi.fn();
    render(<Harness journal={journal} chapterId="c1" keys={['p-1:7']} api={api} onChange={changed} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(async () => expect((await journal.entries()).length).toBe(1));
    changed.mockClear();
    await act(async () => void (await journal.undo((await journal.entries())[0].id)));
    expect(changed).toHaveBeenCalled();
  });

  it('marks the Proof note on the same words fine as read, and Undo puts it back as it was', async () => {
    const api = createMockApi();
    const word = doc.items.find((i) => i.kind === 'w')!;
    const note = (await api.findingsList({})).findings[0]!;
    const linked = {
      ...note,
      id: 'linked',
      category: 'transcript_discrepancy',
      review: { status: 'accepted' as const, note: 'check this' },
      manuscript: { chapter_id: 'c1', expected: word.text, span: { paragraph_id: word.pid } },
    };
    vi.spyOn(api, 'findingsList').mockResolvedValue({ findings: [linked], total: 1 });
    const review = vi
      .spyOn(api, 'findingsReview')
      .mockImplementation(async (request) => ({ ...linked, review: { status: request.status, note: request.note } }));
    vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: [word.key] });
    vi.spyOn(api, 'editingUnaccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: [word.key] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    render(<Harness journal={journal} chapterId="c1" keys={[word.key]} api={api} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    expect(toastUndo.mock.calls[0][0]).toBe('Not flagged any more. The note on Proof is fine as read.');
    expect(review).toHaveBeenCalledWith({ id: 'linked', evidenceVersion: linked.evidence_version ?? '', status: 'dismissed', note: 'check this' });
    await act(async () => {
      expect((await toastUndo.mock.calls[0][1]()).ok).toBe(true);
    });
    expect(review).toHaveBeenLastCalledWith({ id: 'linked', evidenceVersion: linked.evidence_version ?? '', status: 'accepted', note: 'check this' });
  });

  it('keeps the accept when the note cannot be read, and says the note on Proof was not changed', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsList').mockRejectedValue(new Error('The findings could not be read.'));
    vi.spyOn(api, 'editingAccept').mockResolvedValue({ chapterId: 'c1', words: [], changed: ['p-1:7'] });
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    render(<Harness journal={journal} chapterId="c1" keys={['p-1:7']} api={api} />);
    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());
    expect(toastUndo.mock.calls[0][0]).toBe('Not flagged any more. The note on Proof was not changed: The findings could not be read.');
    expect((await journal.entries()).length).toBe(1);
  });

  it('the card’s accept buttons call accept with the word’s keys, then close', () => {
    const props = card({ flag: firstOf(doc, 'mis').key });
    fireEvent.click(screen.getByText('It is right, accept'));
    expect(props.accept).toHaveBeenCalledWith([firstOf(doc, 'mis').key]);
    expect(props.onClose).toHaveBeenCalled();
  });

  // With nothing to take, the card goes as every other button closes it: the keyboard goes to the flagged word.
  it('hands the keyboard to the word when there is nothing to take', () => {
    const um = firstOf(doc, 'extra');
    const word = document.body.appendChild(document.createElement('button'));
    word.dataset.k = um.key;
    try {
      card({ flag: um.key });
      fireEvent.click(screen.getByText('Keep this addition'));
      expect(document.activeElement).toBe(word);
    } finally {
      word.remove();
    }
  });

  it('Keep this addition accepts the whole run of extra words', () => {
    const props = card({ flag: firstOf(doc, 'extra').key });
    fireEvent.click(screen.getByText('Keep this addition'));
    expect(props.accept).toHaveBeenCalledWith(expect.arrayContaining([firstOf(doc, 'extra').key]));
  });
});

describe('hear plays the word with a short margin', () => {
  it('plays the span plus 0.3 s each side', () => {
    const it = firstOf(doc, 'mis');
    const props = card({ flag: it.key });
    fireEvent.click(screen.getByText('Hear the word'));
    expect(props.hear).toHaveBeenCalledWith(Math.max(0, (it.t0 ?? 0) - 0.3), (it.t1 ?? 0) + 0.3);
  });

  it('is disabled with the reason when there is no audio', () => {
    card({ flag: firstOf(doc, 'mis').key, hear: null });
    const b = screen.getByRole('button', { name: 'Hear the word' });
    expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(b.getAttribute('title')).toMatch(/audio/i);
  });
});

describe('actions another slice supplies', () => {
  it('Mark for pickup calls the one shared function with the word’s keys', () => {
    const shared = vi.fn();
    const off = registerFlagAction('markForPickup', shared);
    const props = card({ flag: firstOf(doc, 'miss').key });
    fireEvent.click(screen.getByText('Mark for pickup'));
    expect(shared).toHaveBeenCalledWith([firstOf(doc, 'miss').key]);
    expect(props.onClose).toHaveBeenCalled();
    off();
  });

  it('with none registered, the button is disabled with “Not available yet”', () => {
    card({ flag: firstOf(doc, 'extra').key });
    const b = screen.getByRole('button', { name: 'Delete words and audio…' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('title')).toBe('Not available yet');
  });

  it('Delete words and audio… hands the keys to the registered action and deletes nothing itself', () => {
    const del = vi.fn();
    const off = registerFlagAction('deleteWords', del);
    const props = card({ flag: firstOf(doc, 'extra').key });
    fireEvent.click(screen.getByText('Delete words and audio…'));
    expect(del).toHaveBeenCalledOnce();
    expect(props.accept).not.toHaveBeenCalled();
    off();
  });

  it.each([
    ['after it', ['p-2', 'p-1']],
    ['before it', ['p-1', 'p-2']],
  ] as const)('the card of another line read again %s the last one deletes that read alone', (_, order) => {
    const del = vi.fn();
    const off = registerFlagAction('deleteWords', del);
    const d = docOf(twoRetakes(order));
    card({ flag: d.items.find((i) => i.kind === 'x' && !i.dup)!.key }, d);
    fireEvent.click(screen.getByText('Delete words and audio…'));
    const keys: string[] = del.mock.calls[0]![0];
    expect(keys.map((key) => d.items[d.index.get(key)!]!.text).join(' ')).toBe(LINES['p-1']);
    off();
  });

  // Found by the narrator walkthrough of #4055: after its own delete the card stayed, reading Heard “”.
  it('draws nothing once its words are cut', () => {
    const um = firstOf(doc, 'extra');
    const cut = marksDoc({ cuts: [{ id: 'c1', a: 0, b: 1, mode: 'close', keys: [um.key], off0: um.off0!, off1: um.off1! }] });
    const script = document.body.appendChild(document.createElement('div'));
    script.setAttribute('data-script', '');
    script.tabIndex = 0;
    const props = card({ flag: um.key }, cut);
    expect(screen.queryByRole('note')).toBeNull();
    // It closes for real (an Undo then opens no card), and the keyboard it held goes to the script.
    expect(props.onClose).toHaveBeenCalled();
    expect(document.activeElement).toBe(script);
    script.remove();
  });

  // #4559: "Keep this addition" failed for every added word and closed the card all the same.
  it('keeps the card open when the words cannot be kept', async () => {
    const accept = vi.fn(() => Promise.resolve(false));
    const props = card({ flag: firstOf(doc, 'extra').key, accept });
    await act(async () => void fireEvent.click(screen.getByText('Keep this addition')));
    expect(accept).toHaveBeenCalledOnce();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // A slow answer: the button holds, a second press sends nothing, and a card opened meanwhile is not closed by it.
  it('holds the button while the answer is out, and a late answer closes no other card', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    const accept = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const props = card({ flag: firstOf(doc, 'extra').key, accept });
    fireEvent.click(screen.getByText('Keep this addition'));
    fireEvent.click(screen.getByText('Keep this addition'));
    expect(accept).toHaveBeenCalledOnce();
    expect(screen.getByText('Keep this addition').closest('button')!.getAttribute('aria-busy')).toBe('true');
    cleanup();
    await act(async () => answer(true));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  // Designer's review of #4566: the page draws the card afresh when the list is read again, so it closes on the word reading as kept.
  it('closes itself once its word reads as kept', () => {
    const um = firstOf(doc, 'extra');
    const props = card({ flag: um.key }, marksDoc({ accepted: [um.key] }));
    expect(screen.queryByRole('note')).toBeNull();
    expect(props.onClose).toHaveBeenCalled();
  });

  it('Leave in place closes a doubled read and changes nothing', () => {
    const stack = vi.fn();
    const off = registerFlagAction('stackAsTakes', stack);
    const props = card({ flag: 'dup:p-2' }, dupDoc());
    fireEvent.click(screen.getByText('Leave in place'));
    expect(props.onClose).toHaveBeenCalled();
    expect(stack).not.toHaveBeenCalled();
    off();
  });
});

describe('the legend', () => {
  it('names the model from its id, so a report stored under the old engine name reads the same', () => {
    render(<Legend doc={{ ...doc, engine: { id: 'whisper:small', name: 'Whisper small' } }} />);
    expect(screen.getByRole('group').getAttribute('aria-label')).toBe('What is marked. Flagged by the small model');
    expect(screen.getByTitle('Flagged by the small model').textContent).toBe('Flagged by the small model');
  });

  it('names and counts each kind at 1440 and wider, and names the engine', () => {
    render(<Legend doc={doc} />);
    const group = screen.getByRole('group');
    expect(group.getAttribute('aria-label')).toMatch(/Flagged by the small model/);
    expect(screen.getByText(/Not in the script · 1/)).toBeTruthy();
    expect(screen.getByText(/In the script, not read · 1/)).toBeTruthy();
    expect(screen.getByText(/Misread · 1/)).toBeTruthy();
    expect(screen.getByText(/Low confidence · 1/)).toBeTruthy();
  });

  // XED-5, R4TA-10: narrow headers used to clip the first entry mid-word and shorten the rest to "Extra" and "Low". Entries now keep their
  // full labels, wrap whole onto a hidden line, and the kinds with something marked come first so the empty ones are the ones dropped.
  it('lists the marked kinds first and wraps whole entries rather than clipping one', () => {
    const d = marksDoc({ accepted: [firstOf(doc, 'extra').key, firstOf(doc, 'mis').key] });
    render(<Legend doc={d} />);
    const group = screen.getByRole('group');
    const labels = [...group.querySelectorAll('[data-legend-label]')].map((node) => node.textContent);
    expect(labels).toEqual(['In the script, not read · 1', 'Low confidence · 1', 'Not in the script · 0', 'Misread · 0']);
    expect(group.className).toMatch(/flex-wrap/);
    expect(group.className).not.toMatch(/flex-nowrap/);
  });

  it('shows Not transcribed yet when nothing is aligned', () => {
    const none = { ...doc, aligned: false } as ChapterDoc;
    render(<Legend doc={none} />);
    expect(screen.getByText('Not transcribed yet')).toBeTruthy();
  });

  it('does not count accepted or cut words', () => {
    const d = marksDoc({ accepted: [firstOf(doc, 'mis').key] });
    render(<Legend doc={d} />);
    expect(screen.getByText(/Misread · 0/)).toBeTruthy();
  });
});

describe('keyboard and announcement', () => {
  it('announces the card when it opens', () => {
    const announce = vi.spyOn(overlay, 'announce');
    card({ flag: firstOf(doc, 'miss').key });
    expect(announce).toHaveBeenCalledWith(expect.stringContaining('Not read'));
  });

  it('Escape closes the card and puts focus back on the word', () => {
    const it = firstOf(doc, 'mis');
    const word = document.createElement('span');
    word.tabIndex = -1;
    word.dataset.k = it.key;
    document.body.append(word);
    const props = card({ flag: it.key });
    fireEvent.keyDown(screen.getByRole('note'), { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
    expect(document.activeElement).toBe(word);
    word.remove();
  });

  it('has no axe violations for each card', async () => {
    for (const k of ['mis', 'miss', 'low', 'extra'] as const) {
      cleanup();
      card({ flag: firstOf(doc, k).key });
      const r = await axe.run(screen.getByRole('note'));
      expect(r.violations).toEqual([]);
    }
  });
});

describe('Add marker on the card (#2830)', () => {
  it('puts a marker on the Proof note that names the flagged words, with the one shared button', async () => {
    const api = createMockApi();
    const word = firstOf(doc, 'mis');
    const note = (await api.findingsList({})).findings[0]!;
    const linked = {
      ...note,
      id: 'linked',
      category: 'transcript_discrepancy',
      manuscript: { chapter_id: 'c1', expected: word.text, span: { paragraph_id: word.pid } },
    };
    vi.spyOn(api, 'findingsList').mockResolvedValue({ findings: [linked], total: 1 });
    const t = card({ flag: word.key }, doc, api);
    const addMarker = vi.spyOn(t.daw, 'addMarker');
    const button = await screen.findByRole('button', { name: 'Add marker in REAPER' });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(button);
    await waitFor(() => expect(addMarker).toHaveBeenCalledWith('linked'));
  });

  it('is off, saying why, when no note on Proof names the flagged words', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsList').mockResolvedValue({ findings: [], total: 0 });
    const t = card({ flag: firstOf(doc, 'mis').key }, doc, api);
    const addMarker = vi.spyOn(t.daw, 'addMarker');
    const button = await screen.findByRole('button', { name: 'Add marker in REAPER' });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(button);
    expect(addMarker).not.toHaveBeenCalled();
  });

  // qa-breaker (#2830): a failed read of the notes is not the same answer as "no note names these words".
  it('says the notes could not be read when they could not, not that none names the words', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'findingsList').mockRejectedValue(new Error('The findings could not be read.'));
    card({ flag: firstOf(doc, 'mis').key }, doc, api);
    const button = await screen.findByRole('button', { name: 'Add marker in REAPER' });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'));
    await userEvent.hover(button);
    expect(await screen.findByText('Could not read the notes on Proof.')).toBeTruthy();
    expect(screen.queryByText(/No note on Proof names these words/)).toBeNull();
  });
});
