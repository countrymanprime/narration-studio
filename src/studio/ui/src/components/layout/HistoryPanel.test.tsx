// @vitest-environment jsdom
import { KeymapContext } from '../../input/commandKey';
import { defaultKeymap, keymapFromBindings } from '../../input/keymap';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { createOverlayService, type OverlayService } from '../../overlay/overlayService';
import { createJournal, JOURNAL_LIMIT, type Journal } from '../../studio/journal/createJournal';
import { openHistoryPanel } from './HistoryPanel';
import { ECHO_WINDOW_MS } from '../primitives/echoGuard';

let service: OverlayService;
let journal: Journal;
let last: 'this' | 'other';
beforeEach(() => {
  service = createOverlayService();
  last = 'this';
  journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => last });
});
afterEach(cleanup);

const add = (label: string, daw = false, touches = [label]) =>
  journal.act({ label, touches, daw, run: async () => ({ ok: true, value: 1 }), undo: async () => ({ ok: true, value: 1 }) });

const mount = async (keymap = defaultKeymap()) => {
  render(
    <KeymapContext.Provider value={keymap}>
      <OverlayProvider service={service}>
        <button>Opener</button>
      </OverlayProvider>
    </KeymapContext.Provider>,
  );
  const opener = screen.getByRole('button', { name: 'Opener' });
  opener.focus();
  act(() => void openHistoryPanel(service, journal, () => 'REAPER'));
  return { opener, dialog: await screen.findByRole('dialog', { name: 'Undo history' }) };
};

describe('HistoryPanel', () => {
  it('lists-newest-first-with-label-and-origin', async () => {
    await add('First', false, ['a']);
    await add('Second in REAPER', true, ['b']);
    await add('Third', false, ['c']);
    const { dialog } = await mount();
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(3));
    const items = within(dialog).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Third'),
      expect.stringContaining('Second in REAPER'),
      expect.stringContaining('First'),
    ]);
    expect(items[0]!.textContent).toContain('App');
    // The DAW entry is not last, so it is refused; the other two are undoable (SNR-Q4).
    expect(within(items[1]!).getByText('REAPER')).toBeTruthy();
    expect(within(items[0]!).getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);
    expect(within(dialog).getByText('undoes the newest change')).toBeTruthy();
  });

  // #4455: in the Booth the take keys win over the focused button and the drawer covers the footer that says how to press it.
  it('names the keys that press the focused button when the Booth gives them', async () => {
    act(() => void openHistoryPanel(service, journal, () => 'REAPER', ['Shift', 'Enter']));
    render(<OverlayProvider service={service}>{null}</OverlayProvider>);
    const dialog = await screen.findByRole('dialog', { name: 'Undo history' });
    expect(dialog.textContent).toMatch(/Shift Enter.*presses the focused button ·.*Ctrl Z.*undoes the newest change/);
  });

  it('says nothing of the focused button on other pages', async () => {
    const { dialog } = await mount();
    expect(within(dialog).queryByText(/presses the focused button/)).toBeNull();
  });

  it('refusal-sentence-shows-and-undo-is-off', async () => {
    await add('Marked in REAPER', true, ['a']);
    await add('Later', false, ['b']);
    const { dialog } = await mount();
    const sentence = await within(dialog).findByText("Undo 'Later' first. It came after this.");
    const item = sentence.closest('li')!;
    const button = within(item).getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBe(sentence.id);
    await userEvent.click(button);
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
  });

  it('undo-runs-the-entry-and-reports: ok removes the row and announces', async () => {
    await add('Added a bookmark');
    const { dialog } = await mount();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(dialog).queryAllByRole('listitem')).toHaveLength(0));
    expect(service.getSnapshot().toasts.map((toast) => toast.text)).toEqual(['Undone: Added a bookmark']);
    expect(within(dialog).getByText('Nothing to undo yet.')).toBeTruthy();
  });

  // Alignment audit R4SM-19, XSL-13: the empty sentence comes first, the key hint after it, in key caps.
  it.each([
    ['another key', ['Alt+KeyU'], ['Alt', 'U']],
    ['no key', [], []],
  ])('draws the key Undo has now, with %s', async (_case, keys, caps) => {
    const { dialog } = await mount(keymapFromBindings({ 'undo.last': keys }));
    await within(dialog).findByText('Nothing to undo yet.');
    const hint = within(dialog).queryByText('undoes the newest change');
    expect([...(hint?.querySelectorAll('kbd') ?? [])].map((cap) => cap.textContent)).toEqual(caps);
  });

  it('says it is empty before the key hint, which draws Ctrl Z as key caps', async () => {
    const { dialog } = await mount();
    const empty = await within(dialog).findByText('Nothing to undo yet.');
    const hint = within(dialog).getByText('undoes the newest change');
    expect(empty.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(hint)
        .getAllByRole('img')
        .map((cap) => cap.getAttribute('aria-label') ?? cap.textContent),
    ).toEqual(['Ctrl', 'Z']);
    expect(hint.querySelectorAll('kbd')).toHaveLength(2);
  });

  it('undo-runs-the-entry-and-reports: a refusal shows as a toast and the list is unchanged', async () => {
    await journal.act({
      label: 'Renamed',
      touches: ['a'],
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => ({ ok: false, refusal: { code: 'host', reason: 'The host said no.' } }),
    });
    const { dialog } = await mount();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['The host said no.']));
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1);
  });

  it('tells two changes with the same label apart by the time each was made', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(new Date(2026, 9, 18, 9, 5, 7).getTime());
    await add('Added a bookmark', false, ['a']);
    now.mockReturnValue(new Date(2026, 9, 18, 9, 41, 30).getTime());
    await add('Added a bookmark', false, ['b']);
    const { dialog } = await mount();
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(2));
    const [newest, oldest] = within(dialog).getAllByRole('listitem');
    const time = (item: HTMLElement) => item.querySelector('time')!;
    expect(time(newest!).textContent).toBe(new Date(2026, 9, 18, 9, 41, 30).toLocaleTimeString());
    expect(time(oldest!).textContent).toBe(new Date(2026, 9, 18, 9, 5, 7).toLocaleTimeString());
    expect(time(oldest!).getAttribute('datetime')).toBe(new Date(2026, 9, 18, 9, 5, 7).toISOString());
    now.mockRestore();
  });

  it('says the list is full: at the journal limit a line tells the narrator older changes are gone, below it there is none', async () => {
    for (let n = 0; n < JOURNAL_LIMIT - 1; n++) await add(`Change ${n}`, false, [`t${n}`]);
    const { dialog } = await mount();
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(JOURNAL_LIMIT - 1));
    expect(within(dialog).queryByText(/older changes can no longer be undone/)).toBeNull();
    await act(async () => void (await add('One more', false, ['more'])));
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(JOURNAL_LIMIT));
    expect(within(dialog).getByText(`History keeps the newest ${JOURNAL_LIMIT} changes.`)).toBeTruthy();
    await act(async () => void (await add('Past the limit', false, ['past'])));
    await waitFor(() => expect(within(dialog).queryByText('Change 0')).toBeNull());
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(JOURNAL_LIMIT);
  });

  it('empty-state', async () => {
    const { dialog } = await mount();
    expect(await within(dialog).findByText('Nothing to undo yet.')).toBeTruthy();
    expect(within(dialog).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('rereads-on-change: an entry added while open shows without a reopen', async () => {
    const { dialog } = await mount();
    await within(dialog).findByText('Nothing to undo yet.');
    await act(async () => void (await add('Added later')));
    expect(await within(dialog).findByText('Added later')).toBeTruthy();
  });

  it('open-and-close-through-the-overlay: Escape closes and focus returns to the opener', async () => {
    const { opener } = await mount();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('aria-roles: a dialog named Undo history with a labelled list', async () => {
    await add('One');
    const { dialog } = await mount();
    expect(await within(dialog).findByRole('list', { name: 'Changes, newest first' })).toBeTruthy();
  });
});

describe('HistoryPanel while an Undo is running (#3752)', () => {
  it('marks the row busy until the Undo answers', async () => {
    let finish: () => void = () => undefined;
    await journal.act({
      label: 'Held',
      touches: ['a'],
      run: async () => ({ ok: true, value: 1 }),
      undo: () => new Promise((resolve) => (finish = () => resolve({ ok: true, value: 1 }))),
    });
    const { dialog } = await mount();
    const button = await within(dialog).findByRole('button', { name: 'Undo' });
    await userEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    act(() => finish());
    await waitFor(() => expect(within(dialog).queryByText('Held')).toBeNull());
  });
});

describe('HistoryPanel, an undo the DAW did not confirm (#4417)', () => {
  it('offers Remove from history in place of Undo, and says nothing changed', async () => {
    const undo = vi.fn(async () => ({ ok: false as const, refusal: { code: 'daw-unconfirmed', reason: 'Look first.' } }));
    const made = await journal.act({ label: 'Cut words', touches: ['a'], run: async () => ({ ok: true, value: 1 }), undo });
    if (!made.ok) throw new Error('act refused');
    await journal.undo(made.value.id);
    const { dialog } = await mount();
    const remove = await within(dialog).findByRole('button', { name: 'Remove from history' });
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).toBeNull();
    await userEvent.click(remove);
    await waitFor(() => expect(within(dialog).queryByText('Cut words')).toBeNull());
    expect(service.getSnapshot().toasts.map((t) => t.text)).toContain('Removed from the history. Nothing changed in REAPER.');
  });
});

describe('HistoryPanel, removing the rows an unconfirmed undo leaves (#4417)', () => {
  it('removes the unconfirmed row and then the next of its kind, takes the error down, and the change below can be undone', async () => {
    const cut = (label: string, undo = async () => ({ ok: true as const, value: 1 })) =>
      journal.act({ label, touches: [label], daw: true, dawAction: () => ({ kind: 'cut_range', steps: 1 }), run: async () => ({ ok: true, value: 1 }), undo });
    await add('Added a bookmark', false, ['bookmarks/1']);
    await cut('Older cut');
    await cut('Newer cut', (async () => ({ ok: false, refusal: { code: 'daw-unconfirmed', reason: 'Look first.' } })) as never);
    const { dialog } = await mount();
    await userEvent.click((await within(dialog).findAllByRole('button', { name: 'Undo' }))[0]!);
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Remove from history' }));
    await waitFor(() => expect(within(dialog).queryByText('Newer cut')).toBeNull());
    expect(service.getSnapshot().toasts.map((t) => t.text)).not.toContain('Look first.');
    const next = within(dialog).getByRole('button', { name: 'Remove from history' });
    await waitFor(() => expect(document.activeElement).toBe(next));
    // A press that follows at once is the echo of the first; a fresh one a moment later is the narrator's own.
    await new Promise((resolve) => setTimeout(resolve, ECHO_WINDOW_MS + 50));
    await userEvent.click(next);
    await waitFor(() => expect(within(dialog).queryByText('Older cut')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, ECHO_WINDOW_MS + 50));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(dialog).queryByText('Added a bookmark')).toBeNull());
  });
});

describe('HistoryPanel, the press after a removal (#4417)', () => {
  const lost = async () => ({ ok: false as const, refusal: { code: 'daw-unconfirmed', reason: 'Look first.' } });
  const opened = async () => {
    const undone = vi.fn(async () => ({ ok: true as const, value: 1 }));
    await journal.act({ label: 'Added a bookmark', touches: ['bookmarks/1'], run: async () => ({ ok: true, value: 1 }), undo: undone });
    const made = await journal.act({ label: 'Cut words', touches: ['a'], daw: true, run: async () => ({ ok: true, value: 1 }), undo: lost });
    if (!made.ok) throw new Error('act refused');
    await journal.undo(made.value.id);
    const { dialog } = await mount();
    return { dialog, undone, remove: await within(dialog).findByRole('button', { name: 'Remove from history' }) };
  };

  it('a double press removes the row and does not undo the next one', async () => {
    const { dialog, undone, remove } = await opened();
    await userEvent.dblClick(remove);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(within(dialog).queryByText('Cut words')).toBeNull());
    expect(undone).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, ECHO_WINDOW_MS + 50));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(undone).toHaveBeenCalledOnce());
  });

  it('a held key repeats nothing', async () => {
    const { remove } = await opened();
    expect(fireEvent.keyDown(remove, { key: 'Enter', repeat: true })).toBe(false);
  });
});

describe('HistoryPanel, focus when no row is left to take it (#4417)', () => {
  it('stays in the panel after the only row is removed', async () => {
    const made = await journal.act({
      label: 'Cut words',
      touches: ['a'],
      daw: true,
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => ({ ok: false, refusal: { code: 'daw-unconfirmed', reason: 'Look first.' } }),
    });
    if (!made.ok) throw new Error('act refused');
    await journal.undo(made.value.id);
    const { dialog } = await mount();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Remove from history' }));
    await waitFor(() => expect(within(dialog).queryByText('Cut words')).toBeNull());
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });
});
