// @vitest-environment jsdom
// #2736, #2808: "Treat these as the same in later checks" on a one-word Transcript Compare misread, and the press that stops
// treating them as the same, plus the bounded wait, the stale selection and the re-read after a refusal.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EquivalenceAdded } from '../../../api/contracts/transcript';
import { createEquivalenceMock } from '../../../api/mockHost/equivalences';
import { overlay } from '../../../overlay/overlayService';
import type { Finding } from '../../../types';
import { SAME_WORDS_WAIT_MS, resetSameWordsRequests } from '../../sameWords/sameWords';
import { oneWordMisread, type EquivalenceApi } from './equivalence';
import { QUIET_MS } from '../../../quietWindow';
import { inspectorFinding } from './testFinding';
import { TreatAsSame } from './TreatAsSame';

const NAME = 'Treat these as the same in later checks';
const STOP = 'Stop treating these as the same';
const ADDED = 'Later checks treat “Dinah” and “Dina” as the same. Notes you already have stay.';

const misread = (overrides: Partial<Finding> = {}): Finding =>
  inspectorFinding({
    id: 'f1',
    manuscript: { expected: 'Dinah', recorded: 'Dina', chapter_id: 'chapter-1' },
    evidence: { kind: 'MISREAD' },
    ...overrides,
  });

beforeEach(() => {
  resetSameWordsRequests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function show(finding: Finding, api: EquivalenceApi, props: { inert?: boolean; onReadAgain?: () => void } = {}) {
  const onReadAgain = props.onReadAgain ?? vi.fn();
  const view = render(<TreatAsSame finding={finding} api={api} inert={props.inert} onReadAgain={onReadAgain} />);
  return { ...view, onReadAgain };
}

const mockApi = () => createEquivalenceMock(async (id) => misread({ id }));

/** An api whose add waits until the test answers it. */
function heldApi() {
  const answers: { resolve: (added: boolean) => void; reject: (error: Error) => void }[] = [];
  const api: EquivalenceApi = {
    ...mockApi(),
    transcriptAddEquivalence: vi.fn(
      () =>
        new Promise<EquivalenceAdded>((resolve, reject) =>
          answers.push({ resolve: (added) => resolve({ added, written: 'Dinah', heard: 'Dina', change: added ? '1' : '' }), reject }),
        ),
    ),
  };
  return { api, answers };
}

const button = (name = NAME) => screen.getByRole('button', { name });

describe('oneWordMisread', () => {
  it('is true only for a Transcript Compare misread of one word for one word', () => {
    expect(oneWordMisread(misread())).toBe(true);
    expect(oneWordMisread(misread({ manuscript: { expected: 'pink eyes', recorded: 'pale eyes' } }))).toBe(false);
    expect(oneWordMisread(misread({ manuscript: { expected: 'Dinah', recorded: '' } }))).toBe(false);
    // A word the recogniser heard as two is offered (#3780); three words, or a stray space, are not.
    expect(oneWordMisread(misread({ manuscript: { expected: 'dormouse', recorded: 'door mouse' } }))).toBe(true);
    for (const recorded of ['a door mouse', 'door  mouse', 'door ', ' mouse', 'door\tmouse'])
      expect(oneWordMisread(misread({ manuscript: { expected: 'dormouse', recorded } }))).toBe(false);
    expect(oneWordMisread(misread({ manuscript: { expected: 'Dinah' } }))).toBe(false);
    expect(oneWordMisread(misread({ evidence: { kind: 'SKIPPED' } }))).toBe(false);
    expect(oneWordMisread(misread({ evidence: {} }))).toBe(false);
    expect(oneWordMisread(misread({ analyzer: 'manuscript-teleprompter' }))).toBe(false);
    expect(oneWordMisread(misread({ category: 'pickup' }))).toBe(false);
    expect(oneWordMisread(misread({ manuscript: { expected: 'a\tb', recorded: 'ab' } }))).toBe(false);
    // Emoji and right-to-left words are words like any other.
    expect(oneWordMisread(misread({ manuscript: { expected: 'שלום', recorded: 'שלם' } }))).toBe(true);
    expect(oneWordMisread(misread({ manuscript: { expected: '👋🏽', recorded: '👋' } }))).toBe(true);
    expect(oneWordMisread(misread({ manuscript: { expected: '👨\u200d👩\u200d👧', recorded: '👪' } }))).toBe(true);
  });

  // qa B2 and B4 on #2807: the words the host refuses (a comma or # the file would split, any Unicode space, control character or
  // byte-order mark, nothing left after stripping, or the same word in another case) get no button, so it never offers a refusal.
  it.each([
    ['a comma', 'a,b', 'ab'],
    ['a #', 'ab', 'a#b'],
    ['a no-break space', 'x\u00a0y', 'xy'],
    ['a line separator', 'x\u2028y', 'xy'],
    ['a next-line control', 'x\u0085y', 'xy'],
    ['a vertical tab', 'x\vy', 'xy'],
    ['a form feed', 'x\fy', 'xy'],
    ['an ideographic space', 'x\u3000y', 'xy'],
    ['a NUL', 'x\u0000y', 'xy'],
    ['a byte-order mark', '\ufeffDinah', 'Dina'],
    ['only a no-break space', '\u00a0', 'Dina'],
    ['the same word in another case', 'Dinah', 'dinah'],
  ])('is false for %s', (_name, expected, recorded) => {
    expect(oneWordMisread(misread({ manuscript: { expected, recorded } }))).toBe(false);
  });
});

describe('TreatAsSame', () => {
  it('Not a one-word misread: no button', () => {
    show(misread({ manuscript: { expected: 'pink eyes', recorded: 'pale eyes' } }), mockApi());
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
  });

  it('One-word misread note: the button, enabled, with its tooltip', async () => {
    show(misread(), mockApi());
    expect(button().getAttribute('aria-disabled')).toBeNull();
    expect(button().getAttribute('data-tinted')).toBeNull();
    act(() => button().focus());
    expect((await screen.findByRole('tooltip')).textContent).toBe(NAME);
  });

  it('is off while the evidence changed', () => {
    show(misread(), mockApi(), { inert: true });
    expect((button() as HTMLButtonElement).disabled || button().getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('Pending: busy, and a second press is ignored', async () => {
    const { api, answers } = heldApi();
    show(misread(), api);
    await userEvent.click(button());
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBe('true'));
    await userEvent.click(button());
    expect(api.transcriptAddEquivalence).toHaveBeenCalledTimes(1);
    expect(api.transcriptAddEquivalence).toHaveBeenCalledWith('f1');
    await act(async () => answers[0]!.resolve(true));
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBeNull());
  });

  it("Added: the message with Undo, the button on and tinted with no pressed state, and the note's decision left alone", async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { onReadAgain } = show(misread({ review: { status: 'accepted' } }), mockApi());
    await userEvent.click(button());
    await waitFor(() => expect(button(STOP).getAttribute('data-tinted')).toBe('true'));
    expect(button(STOP).getAttribute('aria-pressed')).toBeNull();
    expect(toastUndo).toHaveBeenCalledWith(ADDED, expect.any(Function), expect.objectContaining({ topic: 'same-words' }));
    expect(onReadAgain).not.toHaveBeenCalled();
  });

  it("the message's Undo takes the pair back and the button goes off", async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const api = mockApi();
    show(misread(), api);
    await userEvent.click(button());
    await waitFor(() => expect(button(STOP)).toBeTruthy());
    await act(async () => void (await toastUndo.mock.calls[0]![1]()));
    await waitFor(() => expect(button().getAttribute('data-tinted')).toBeNull());
    expect(await api.transcriptEquivalences()).toEqual([]);
  });

  it('a pair from an earlier start of the app shows as on, in any order and case, and a press stops treating it as the same', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const api = mockApi();
    await api.transcriptAddEquivalenceWords('DINA', 'dinah');
    show(misread(), api);
    await userEvent.click(await screen.findByRole('button', { name: STOP }));
    await waitFor(() => expect(button()).toBeTruthy());
    expect(await api.transcriptEquivalences()).toEqual([]);
    expect(toastUndo).toHaveBeenCalledWith(
      '“DINA” and “dinah” are no longer the same. Check a chapter again to flag them.',
      expect.any(Function),
      expect.anything(),
    );
  });

  it('Already the same but not listed (the host knows it): it says so, with no Undo', async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { api, answers } = heldApi();
    show(misread(), api);
    await userEvent.click(button());
    await act(async () => answers[0]!.resolve(false));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('“Dinah” and “Dina” are already the same.', { topic: 'same-words' }));
    expect(toastUndo).not.toHaveBeenCalled();
  });

  it("Refused or error: the host's sentence in an error toast, nothing in the flow, and the page reads its notes again", async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const { api, answers } = heldApi();
    const { onReadAgain } = show(misread(), api);
    await userEvent.click(button());
    const sentence = 'Only a note where one word was read as one or two other words can be treated as the same word in later checks.';
    await act(async () => answers[0]!.reject(new Error(sentence)));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(sentence, { tone: 'error', topic: 'same-words' }));
    expect(onReadAgain).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(sentence)).toBeNull();
    expect(button().getAttribute('aria-busy')).toBeNull();
  });
});

// The answer swaps what the button does, in the same spot (code review on #5236): a double press must not add and then remove.
describe('TreatAsSame: a second press right after the swap', () => {
  const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, QUIET_MS + 50)));

  it('is ignored after an add and after a removal, and counts once the moment has passed', async () => {
    const api = mockApi();
    const add = vi.spyOn(api, 'transcriptAddEquivalence');
    const remove = vi.spyOn(api, 'transcriptRemoveEquivalence');
    // The list has been read before the first press, as it has by the time a narrator presses.
    const read = vi.spyOn(api, 'transcriptEquivalences');
    show(misread(), api);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => {});
    await userEvent.click(button());
    await userEvent.click(await screen.findByRole('button', { name: STOP }));
    expect(remove).not.toHaveBeenCalled();
    await pause();
    await userEvent.click(button(STOP));
    await userEvent.click(await screen.findByRole('button', { name: NAME }));
    expect(add).toHaveBeenCalledTimes(1);
    await pause();
    await userEvent.click(button());
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
  });
});

describe('TreatAsSame: the host that never answers, and the narrator who moves on', () => {
  it(`stops being busy after ${SAME_WORDS_WAIT_MS} ms with no answer, says so, and ignores the late answer`, async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { api, answers } = heldApi();
    show(misread(), api);
    act(() => button().click());
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBe('true'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(SAME_WORDS_WAIT_MS + 100)));
    expect(button().getAttribute('aria-busy')).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^The app did not answer/), { tone: 'error', topic: 'same-words' });
    // A press after the wait is a new request, and the first one's late answer does not end it.
    act(() => button().click());
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBe('true'));
    await act(async () => answers[0]!.resolve(true));
    expect(button().getAttribute('aria-busy')).toBe('true');
    expect(toastUndo).not.toHaveBeenCalled();
    await act(async () => answers[1]!.resolve(false));
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBeNull());
  });

  it('keeps the note busy when the narrator selects another note and comes back, so there is no second request', async () => {
    const { api, answers } = heldApi();
    const { rerender, onReadAgain } = show(misread(), api);
    await userEvent.click(button());
    const other = misread({ id: 'f2', manuscript: { expected: 'Alice', recorded: 'Alyss' } });
    rerender(<TreatAsSame finding={other} api={api} onReadAgain={onReadAgain} />);
    // The other note is not busy: the request belongs to f1.
    expect(button().getAttribute('aria-busy')).toBeNull();
    rerender(<TreatAsSame finding={misread()} api={api} onReadAgain={onReadAgain} />);
    expect(button().getAttribute('aria-busy')).toBe('true');
    await userEvent.click(button());
    expect(api.transcriptAddEquivalence).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]!.resolve(true));
  });

  it('keeps the request when Proof is left and opened again', async () => {
    const { api, answers } = heldApi();
    const first = show(misread(), api);
    await userEvent.click(button());
    first.unmount();
    show(misread(), api);
    expect(button().getAttribute('aria-busy')).toBe('true');
    await act(async () => answers[0]!.resolve(true));
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBeNull());
  });
});
