// @vitest-environment jsdom
// #2808: the one list of words treated as the same: add, find, remove by keyboard, Undo, and a read that fails.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import type { NarrationApi } from '../../types';
import { SameWordsList } from './SameWordsDialog';
import { SAME_WORDS_WAIT_MS, resetSameWordsRequests } from './sameWords';

const EMPTY = 'No words yet. On Proof, the equals button on a misread adds them.';

beforeEach(() => {
  resetSameWordsRequests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (api: NarrationApi = createMockApi()) => {
  render(
    <ApiProvider api={api}>
      <SameWordsList close={() => {}} />
    </ApiProvider>,
  );
  return api;
};

async function seeded(...pairs: [string, string][]) {
  const api = createMockApi();
  for (const [written, heard] of pairs) await api.transcriptAddEquivalenceWords(written, heard);
  return api;
}

const box = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const removeName = (written: string, heard: string) => `Remove ${written} = ${heard}`;
const rowNames = () => screen.queryAllByRole('button', { name: /^Remove / }).map((button) => button.getAttribute('aria-label'));

describe('Words treated as the same', () => {
  it('says there are none yet, with no search', async () => {
    show();
    expect(await screen.findByText(EMPTY)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Find a word' })).toBeNull();
  });

  it('adds a typed pair with Enter, empties the boxes and goes back to Script', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    show();
    await userEvent.type(box('Script'), 'mad');
    await userEvent.type(box('Heard as'), 'made{Enter}');
    expect(await screen.findByRole('button', { name: removeName('mad', 'made') })).toBeTruthy();
    expect(box('Script').value).toBe('');
    expect(box('Heard as').value).toBe('');
    await waitFor(() => expect(document.activeElement).toBe(box('Script')));
    expect(toastUndo.mock.calls[0]![0]).toBe('Later checks treat “mad” and “made” as the same. Notes you already have stay.');
  });

  it('leaves the keyboard where the narrator went while the host was answering', async () => {
    const api = createMockApi();
    const add = api.transcriptAddEquivalenceWords;
    let answer = () => {};
    api.transcriptAddEquivalenceWords = (written, heard) => new Promise((resolve) => (answer = () => resolve(add(written, heard))));
    show(api);
    await userEvent.type(box('Script'), 'mad');
    await userEvent.type(box('Heard as'), 'made{Enter}');
    await userEvent.tab();
    const left = document.activeElement;
    await act(async () => answer());
    await waitFor(() => expect(box('Script').value).toBe(''));
    expect(document.activeElement).toBe(left);
  });

  it("a refused add's message gives way to the next change's message and its Undo", async () => {
    show();
    await userEvent.type(box('Script'), 'a,b');
    await userEvent.type(box('Heard as'), 'ab{Enter}');
    const messages = () => overlay.getSnapshot().toasts.filter((toast) => toast.topic === 'same-words');
    await waitFor(() => expect(messages()[0]?.text).toContain('comma or #'));
    await userEvent.clear(box('Script'));
    await userEvent.type(box('Script'), 'mad{Enter}');
    await waitFor(() => expect(messages().map((toast) => toast.text)).toEqual(['Later checks treat “mad” and “ab” as the same. Notes you already have stay.']));
    expect(messages()[0]?.action?.label).toBe('Undo');
  });

  it("keeps what was typed when the host refuses it, and says the host's sentence", async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    show();
    await userEvent.type(box('Script'), 'a,b');
    await userEvent.type(box('Heard as'), 'ab{Enter}');
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('comma or #'), { tone: 'error', topic: 'same-words' }));
    expect(box('Script').value).toBe('a,b');
  });

  it('asks for both words before asking the host', async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const api = show();
    const add = vi.spyOn(api, 'transcriptAddEquivalenceWords');
    await userEvent.click(screen.getByRole('button', { name: 'Add pair' }));
    expect(toast).toHaveBeenCalledWith('Type the script’s word and what was heard for it.', { tone: 'error', topic: 'same-words' });
    expect(add).not.toHaveBeenCalled();
  });

  it('finds a word on either side, and says when none matches', async () => {
    show(await seeded(['mad', 'made'], ['hare', 'hair']));
    await screen.findByRole('button', { name: removeName('mad', 'made') });
    await userEvent.type(box('Find a word'), 'HAIR');
    expect(rowNames()).toEqual([removeName('hare', 'hair')]);
    await userEvent.type(box('Find a word'), 'zz');
    expect(screen.getByText('No word matches “HAIRzz”.')).toBeTruthy();
  });

  it.each([
    ['the first', 0, 'hare'],
    ['a middle', 1, 'quad'],
    ['the last', 2, 'mad'],
  ])('removes %s row by keyboard and keeps the keyboard on the row that takes its place', async (_name, index, next) => {
    vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    show(await seeded(['alice', 'alas'], ['hare', 'hair'], ['quad', 'squad']));
    await screen.findByRole('button', { name: removeName('alice', 'alas') });
    const target = screen.getAllByRole('button', { name: /^Remove / })[index]!;
    act(() => target.focus());
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    // The last row's neighbour is the one above it.
    const expected = index === 2 ? 'hare' : next;
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toContain(`Remove ${expected} =`));
  });

  it('removing says so with Undo, and Undo puts the row back', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    show(await seeded(['mad', 'made']));
    await userEvent.click(await screen.findByRole('button', { name: removeName('mad', 'made') }));
    expect(await screen.findByText(EMPTY)).toBeTruthy();
    expect(toastUndo.mock.calls[0]![0]).toBe('“mad” and “made” are no longer the same. Check a chapter again to flag them.');
    await act(async () => void (await toastUndo.mock.calls[0]![1]()));
    expect(await screen.findByRole('button', { name: removeName('mad', 'made') })).toBeTruthy();
  });

  it('shows Not read with Retry, never an empty list, while the list cannot be read', async () => {
    let fail = true;
    const api = createMockApi();
    const read = api.transcriptEquivalences;
    api.transcriptEquivalences = () => (fail ? Promise.reject(new Error('locked')) : read());
    show(api);
    const notRead = await screen.findByText('Not read');
    expect(screen.queryByText(EMPTY)).toBeNull();
    fail = false;
    await userEvent.click(within(notRead.parentElement!).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(EMPTY)).toBeTruthy();
  });

  it('reads a failed list again by itself, never shows it as empty, and its message has no button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast');
    const api = createMockApi();
    await api.transcriptAddEquivalenceWords('mad', 'made');
    const read = api.transcriptEquivalences;
    let failures = 3;
    const reads = vi.fn(() => (failures-- > 0 ? Promise.reject(new Error('locked')) : read()));
    api.transcriptEquivalences = reads;
    show(api);
    expect(await screen.findByText('Not read')).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(reads).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(EMPTY)).toBeNull();
    const said = toast.mock.calls.find(([text]) => /could not be read/.test(text));
    expect(said).toBeTruthy();
    expect(said![1]).not.toHaveProperty('action');
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(await screen.findByRole('button', { name: removeName('mad', 'made') })).toBeTruthy();
    vi.useRealTimers();
  });

  it('reads the list again once a host that did not answer in time answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const api = createMockApi();
    const add = api.transcriptAddEquivalenceWords;
    let answer = () => {};
    api.transcriptAddEquivalenceWords = (written, heard) => new Promise((resolve) => (answer = () => void add(written, heard).then(resolve)));
    show(api);
    await userEvent.type(box('Script'), 'mad');
    await userEvent.type(box('Heard as'), 'made{Enter}');
    await act(async () => void (await vi.advanceTimersByTimeAsync(SAME_WORDS_WAIT_MS + 100)));
    expect(screen.queryByRole('button', { name: removeName('mad', 'made') })).toBeNull();
    await act(async () => answer());
    expect(await screen.findByRole('button', { name: removeName('mad', 'made') })).toBeTruthy();
    vi.useRealTimers();
  });

  it('sends one add for a second press while the first is out', async () => {
    const api = createMockApi();
    const add = vi.fn(() => new Promise<never>(() => {}));
    api.transcriptAddEquivalenceWords = add;
    show(api);
    await userEvent.type(box('Script'), 'mad');
    await userEvent.type(box('Heard as'), 'made{Enter}{Enter}');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('gives back what was typed and not added when it is opened again', async () => {
    const api = show();
    await userEvent.type(box('Script'), 'mad');
    cleanup();
    show(api);
    expect(box('Script').value).toBe('mad');
  });

  it('holds long, right-to-left and emoji words', async () => {
    const long = 'x'.repeat(300);
    // A file written by hand may hold words the app would not add.
    const api = createMockApi();
    api.transcriptEquivalences = async () => [
      { written: long, heard: ['y'] },
      { written: 'שָׁלוֹם', heard: ['שלם'] },
      { written: '👨‍👩‍👧', heard: ['👪'] },
    ];
    show(api);
    expect(await screen.findByRole('button', { name: removeName(long, 'y') })).toBeTruthy();
    expect(rowNames()).toHaveLength(3);
  });
});
