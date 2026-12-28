// @vitest-environment jsdom
// The Relationships table (the mock's Relationships and EntryPicker, SN-B92 G11, ruling SB-7, gap SB-4): each row is the relationship and the other
// entry; one written from the other entry's side is marked as incoming; while editing the text and the other entry change in place, and Add and Remove work.
import userEvent from '@testing-library/user-event';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { CommandRouter } from '../../input/router';
import { createMockApi } from '../../api/mockApi';
import { StudioProvider } from '../../studio/StudioProvider';
import { Guide } from './Guide';
import { ECHO_WINDOW_MS } from '../primitives/echoGuard';

afterEach(() => cleanup());

async function renderAlice() {
  window.localStorage.clear();
  const api = createMockApi();
  const relate = vi.spyOn(api, 'guideRelate');
  const unrelate = vi.spyOn(api, 'guideUnrelate');
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <CommandRouter>
            <Guide notify={vi.fn()} goToManuscript={vi.fn()} />
          </CommandRouter>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Alice' });
  return { api, relate, unrelate };
}
const table = () => screen.getByRole('table', { name: 'Relationships' });
const rowOf = (label: string) => within(table()).getByText(label).closest('tr')!;

describe('the Relationships table', () => {
  it("starts its first column at the card's text edge, level with Properties and the labels above it (alignment audit SBX-13)", async () => {
    await renderAlice();
    expect(table().className).toContain('[&_tr>:first-child]:pl-0');
  });

  it('marks the incoming rows in edit view too, so editing one is not mistaken for the other direction (R3SB1-1)', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    expect(within(table()).getAllByRole('img', { name: 'Incoming' })).toHaveLength(3);
  });

  it('opens the picker as a dialog named for the relationship, and shows an untyped entry as "Type not set" (R4SB-2)', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    // Alice's own rows come first: "follows White Rabbit" is the first.
    fireEvent.click(within(table()).getAllByRole('button', { name: 'To: White Rabbit' })[0]);
    const picker = await screen.findByRole('dialog', { name: 'Related entry for “follows”' });
    const hare = within(picker).getByRole('option', { name: /March Hare/ });
    expect(hare.textContent).toContain('Type not set');
    fireEvent.keyDown(within(picker).getByRole('combobox', { name: 'Search entries' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Related entry for “follows”' })).toBeNull());
  });

  it('shows the relationship and the other entry, and marks the ones written from the other entry', async () => {
    await renderAlice();
    const outgoing = rowOf('follows');
    expect(within(outgoing).getByText('White Rabbit')).toBeTruthy();
    expect(within(outgoing).queryByRole('img', { name: 'Incoming' })).toBeNull();
    // White Rabbit holds "is followed by Alice": from Alice's side that is a relationship she receives.
    const incoming = rowOf('is followed by');
    expect(within(incoming).getByText('White Rabbit')).toBeTruthy();
    expect(within(incoming).getByRole('img', { name: 'Incoming' })).toBeTruthy();
    expect(within(table()).getAllByRole('img', { name: 'Incoming' })).toHaveLength(3);
  });

  it('adds a relationship: a blank row, the text, then the entry from the picker, and nothing is written before both', async () => {
    const { relate } = await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a relationship' }));
    const rows = within(table()).getAllByRole('row');
    const blank = rows[rows.length - 1];
    fireEvent.change(within(blank).getByRole('combobox', { name: 'Relationship' }), { target: { value: 'pours tea for' } });
    fireEvent.blur(within(blank).getByRole('combobox', { name: 'Relationship' }));
    expect(relate).not.toHaveBeenCalled();

    fireEvent.click(within(blank).getByRole('button', { name: 'To: choose an entry' }));
    // The picker searches the entries, and never offers the entry being edited.
    const search = await screen.findByRole('combobox', { name: 'Search entries' });
    fireEvent.change(search, { target: { value: 'hat' } });
    const options = within(screen.getByRole('listbox', { name: 'Matching entries' })).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Hatter')]));
    expect(options.some((option) => option.textContent?.includes('Alice'))).toBe(false);
    // Enter picks the first match.
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(relate).toHaveBeenCalledWith('alice', 'mad-hatter', 'pours tea for'));
    // The new row is Alice's own relationship, so it is not marked, and the blank row is gone.
    await waitFor(() => expect(screen.getByDisplayValue('pours tea for')).toBeTruthy());
    expect(
      within(table())
        .getAllByRole('combobox', { name: 'Relationship' })
        .map((box) => (box as HTMLInputElement).value),
    ).not.toContain('');
  });

  it('emptying a started relationship label and leaving the box leaves it empty (#3457)', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a relationship' }));
    const rows = within(table()).getAllByRole('row');
    const box = () => within(within(table()).getAllByRole('row').at(-1)!).getByRole('combobox', { name: 'Relationship' }) as HTMLInputElement;
    fireEvent.change(box(), { target: { value: 'x' } });
    fireEvent.blur(box());
    expect(box().value).toBe('x');
    fireEvent.change(box(), { target: { value: '' } });
    fireEvent.blur(box());
    expect(rows).toBeTruthy();
    expect(box().value).toBe('');
  });

  it('changes a relationship in place: the text, and the other entry, each written as the new one and then the old removed', async () => {
    const { relate, unrelate } = await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const label = screen.getByDisplayValue('follows');
    fireEvent.change(label, { target: { value: 'chases' } });
    fireEvent.blur(label);
    await waitFor(() => expect(relate).toHaveBeenCalledWith('alice', 'white-rabbit', 'chases'));
    await waitFor(() => expect(unrelate).toHaveBeenCalledWith('alice', 'white-rabbit', 'follows'));
    await waitFor(() => expect(screen.getByDisplayValue('chases')).toBeTruthy());

    // The write is over once Add is enabled again.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Add a relationship' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(screen.getByDisplayValue('chases').closest('tr')!).getByRole('button', { name: /^To: / }));
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Matching entries' })).getByRole('option', { name: /^Hatter/ }));
    await waitFor(() => expect(relate).toHaveBeenCalledWith('alice', 'mad-hatter', 'chases'));
    await waitFor(() => expect(unrelate).toHaveBeenCalledWith('alice', 'white-rabbit', 'chases'));
  });

  it('puts the text back when it is emptied, and writes nothing', async () => {
    const { relate, unrelate } = await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const label = screen.getByDisplayValue('follows') as HTMLInputElement;
    fireEvent.change(label, { target: { value: '  ' } });
    fireEvent.blur(label);
    expect(label.value).toBe('follows');
    expect(relate).not.toHaveBeenCalled();
    expect(unrelate).not.toHaveBeenCalled();
  });

  it('removes a relationship, from either side', async () => {
    const { unrelate } = await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(within(screen.getByDisplayValue('follows').closest('tr')!).getByRole('button', { name: 'Remove relationship' }), { detail: 1 });
    await waitFor(() => expect(unrelate).toHaveBeenCalledWith('alice', 'white-rabbit', 'follows'));
    // An incoming one is held by the other entry, so that is the one it is removed from.
    await waitFor(() => expect(screen.queryByDisplayValue('follows')).toBeNull());
    fireEvent.click(within(screen.getByDisplayValue('is followed by').closest('tr')!).getByRole('button', { name: 'Remove relationship' }), { detail: 1 });
    await waitFor(() => expect(unrelate).toHaveBeenCalledWith('white-rabbit', 'alice', 'is followed by'));
    await waitFor(() => expect(screen.queryByDisplayValue('is followed by')).toBeNull());
  });

  // #4466: the other rows are off while the removal is saved, so focus waits for them, and the last one hands it to Add.
  it('puts focus on the next relationship after a key press, and on Add after the last one', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    const bins = () => within(table()).queryAllByRole('button', { name: 'Remove relationship' });
    for (let left = bins().length; left > 0; left -= 1) {
      await new Promise((resolve) => setTimeout(resolve, ECHO_WINDOW_MS + 20));
      bins()[0]!.focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(bins()).toHaveLength(left - 1));
      const next = () => bins()[0] ?? screen.getByRole('button', { name: 'Add a relationship' });
      await waitFor(() => expect(document.activeElement).toBe(next()));
    }
  }, 20_000);

  it('moves the highlight in the picker with the arrow keys, and Enter picks the highlighted entry (#4401)', async () => {
    const { relate } = await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    await user.click(within(screen.getByDisplayValue('follows').closest('tr')!).getByRole('button', { name: /^To: / }));
    const options = within(await screen.findByRole('listbox', { name: 'Matching entries' })).getAllByRole('option');
    const second = options[1]!;
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('combobox', { name: 'Search entries' }).getAttribute('aria-activedescendant')).toBe(second.id);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(relate).toHaveBeenCalledTimes(1));
  });

  // #4401: the changed relationship is a new row, so the focus has to follow it.
  const onControl = async (row: () => HTMLElement, name: RegExp | string, role: 'button' | 'combobox') =>
    waitFor(() => expect(document.activeElement).toBe(within(row()).getByRole(role, { name })));
  const rowWith = (label: string) => () => screen.getByDisplayValue(label).closest('tr')!;
  // The old row shows the typed words or the picked entry too, so a test waits for it to go before it looks for the new one.
  const gone = (row: HTMLElement) => waitFor(() => expect(row.isConnected).toBe(false));

  it('puts focus back on the To button after another entry is picked', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    const old = rowWith('follows')();
    within(old).getByRole('button', { name: /^To: / }).focus();
    await user.keyboard('{Enter}');
    await user.type(await screen.findByRole('combobox', { name: 'Search entries' }), 'hatter{Enter}');
    await gone(old);
    await onControl(rowWith('follows'), /^To: .*Hatter/, 'button');
  });

  it('puts focus on the To button of the row a first pick completes', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a relationship' }));
    const user = userEvent.setup();
    const blank = within(table()).getAllByRole('row').at(-1)!;
    await user.type(within(blank).getByRole('combobox', { name: 'Relationship' }), 'pours tea for');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.type(await screen.findByRole('combobox', { name: 'Search entries' }), 'hatter{Enter}');
    await gone(blank);
    await onControl(rowWith('pours tea for'), /^To: .*Hatter/, 'button');
  });

  it('keeps focus on the relationship box after Enter writes a new relationship, and on the To button after Tab', async () => {
    await renderAlice();
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    const first = rowWith('follows')();
    await user.clear(screen.getByDisplayValue('follows'));
    await user.keyboard('chases{Enter}');
    await gone(first);
    await onControl(rowWith('chases'), 'Relationship', 'combobox');
    const second = rowWith('chases')();
    await user.clear(screen.getByDisplayValue('chases'));
    await user.keyboard('trails');
    await user.tab();
    await gone(second);
    await onControl(rowWith('trails'), /^To: /, 'button');
  });

  it('still follows the change being written when a second pick is refused meanwhile', async () => {
    const { api, relate } = await renderAlice();
    relate.mockRestore();
    const write = api.guideRelate.bind(api);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = vi.spyOn(api, 'guideRelate').mockImplementation(async (...args) => {
      await held;
      return write(...args);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    const old = rowWith('follows')();
    await user.clear(screen.getByDisplayValue('follows'));
    await user.keyboard('chases');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.type(await screen.findByRole('combobox', { name: 'Search entries' }), 'hatter{Enter}');
    // The picker has gone and the keyboard is back on the old row before the write lands.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(within(old).getByRole('button', { name: /^To: / })));
    release();
    await gone(old);
    await onControl(rowWith('chases'), /^To: /, 'button');
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('leaves the focus where the narrator moved it while a change was being written', async () => {
    const { api, relate } = await renderAlice();
    relate.mockRestore();
    const write = api.guideRelate.bind(api);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(api, 'guideRelate').mockImplementation(async (...args) => {
      await held;
      return write(...args);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const user = userEvent.setup();
    const old = rowWith('follows')();
    await user.clear(screen.getByDisplayValue('follows'));
    await user.keyboard('chases{Enter}');
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.click(name);
    release();
    await gone(old);
    // The write is over once Add is on again, so any focus move has happened by then.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Add a relationship' }) as HTMLButtonElement).disabled).toBe(false));
    expect(document.activeElement).toBe(name);
  });
});
