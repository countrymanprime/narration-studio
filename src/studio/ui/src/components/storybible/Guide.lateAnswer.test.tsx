// @vitest-environment jsdom
// An answer that lands after the narrator has opened another entry refreshes the list and nothing else: it does not change which entry is open
// or what is being typed there (#4522).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { CommandRouter } from '../../input/router';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { StudioProvider } from '../../studio/StudioProvider';
import { entryRows, rowName } from './entryTableTestKit';
import { Guide } from './Guide';
import source from './GuideDetail.tsx?raw';

afterEach(cleanup);

/** A host call that answers when the test says. */
function held<
  K extends
    | 'guideEdit'
    | 'guideSetLocked'
    | 'guideEntities'
    | 'guideRescan'
    | 'guideSetSpeakerColor'
    | 'guideRelate'
    | 'guideUnrelate'
    | 'guideMerge'
    | 'guideDelete'
    | 'guideMarkReviewed'
    | 'guideCreate',
>(api: ReturnType<typeof createMockApi>, call: K) {
  let settle: (failure?: Error) => void = () => undefined;
  const gate = new Promise<void>((resolve, reject) => (settle = (failure) => (failure ? reject(failure) : resolve())));
  const real = api[call].bind(api) as (...args: unknown[]) => Promise<unknown>;
  vi.spyOn(api, call).mockImplementation((async (...args: unknown[]) => {
    await gate;
    return real(...args);
  }) as never);
  return (failure?: Error) => act(async () => settle(failure));
}

/** The way off the page and back that the shell's nav is. */
function Nav() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/script')}>
      Leave
    </button>
  );
}

async function renderGuide(prepare?: (api: ReturnType<typeof createMockApi>) => Promise<unknown>) {
  window.localStorage.clear();
  const api = createMockApi();
  await prepare?.(api);
  const notify = vi.fn();
  render(
    <MemoryRouter initialEntries={['/story-bible']}>
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayProvider>
            <CommandRouter>
              <Nav />
              <Routes>
                <Route path="/story-bible" element={<Guide notify={notify} goToManuscript={vi.fn()} />} />
                <Route path="/script" element={<p>Script page</p>} />
              </Routes>
            </CommandRouter>
          </OverlayProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findAllByText('Alice');
  return { api, notify };
}

const heading = (name: string) => screen.queryByRole('heading', { level: 2, name });
const openEntry = async (name: string) => {
  fireEvent.click(entryRows().find((row) => rowName(row) === name)!);
  await waitFor(() => expect(heading(name)).not.toBeNull());
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }), { detail: 1 });
/** Opens another entry and types in its name; answers the box. */
async function typeElsewhere() {
  await openEntry('Caterpillar');
  press('Edit this entry');
  const box = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
  fireEvent.change(box, { target: { value: 'Caterpillar Blue' } });
  box.focus();
  return box;
}
function expectLeftAlone(box: HTMLInputElement) {
  expect(heading('Alice')).toBeNull();
  expect(box.isConnected).toBe(true);
  expect(box.value).toBe('Caterpillar Blue');
  expect(document.activeElement).toBe(box);
}

describe('a late answer for another entry', () => {
  it.each([
    ['Save', 'guideEdit', 'Saved “Alice”.'],
    ['Lock', 'guideSetLocked', '“Alice” locked.'],
  ] as const)('%s that worked leaves the open entry and its typed text, and names the entry', async (action, call, said) => {
    const { api, notify } = await renderGuide();
    const answer = held(api, call);
    await openEntry('Alice');
    if (action === 'Save') {
      press('Edit this entry');
      press('Save changes to this entry');
    } else press('Lock entry');
    const box = await typeElsewhere();
    await answer();
    await waitFor(() => expect(notify).toHaveBeenCalledWith(said));
    await act(async () => {});
    expectLeftAlone(box);
  });

  it('that failed names the entry and offers Open, which goes to its row', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    const box = await typeElsewhere();
    await answer(new Error('The file is in use.'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^“Alice” was not locked: /), 'error', expect.anything()));
    expectLeftAlone(box);
    const offered = notify.mock.calls.find((call) => call[1] === 'error')![2] as { label: string; onAction: () => void };
    expect(offered.label).toBe('Open');
    await act(async () => offered.onAction());
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    await waitFor(() => expect(document.activeElement?.closest('[data-entry-id]')?.getAttribute('data-entry-id')).toBe('alice'));
  });

  it('Open after the narrator has left the Story Bible goes back to the entry, with focus on its row', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await screen.findByText('Script page');
    await answer(new Error('The file is in use.'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^“Alice” was not locked: /), 'error', expect.anything()));
    const offered = notify.mock.calls.find((call) => call[1] === 'error')![2] as { onAction: () => void };
    await act(async () => offered.onAction());
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    await waitFor(() => expect(document.activeElement?.closest('[data-entry-id]')?.getAttribute('data-entry-id')).toBe('alice'));
  });

  it('a Save that failed says the entry was not saved', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideEdit');
    await openEntry('Alice');
    press('Edit this entry');
    press('Save changes to this entry');
    await typeElsewhere();
    await answer(new Error('The file is in use.'));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringMatching(/^“Alice” was not saved: /),
        'error',
        expect.anything(),
        undefined,
        undefined,
        expect.stringContaining('kept-text:'),
      ),
    );
  });

  it('a new entry still being made leaves a second new entry and its typed name alone', async () => {
    const { api, notify } = await renderGuide();
    let finish: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const real = api.guideCreate.bind(api);
    vi.spyOn(api, 'guideCreate').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose category' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Character/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    const discard = await screen.findByRole('button', { name: /Discard/, hidden: false }).catch(() => null);
    if (discard && screen.queryByRole('alertdialog')) fireEvent.click(discard);
    const box = (await screen.findByDisplayValue(/New entity/)) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'The second one' } });
    await act(async () => finish());
    await act(async () => {});
    expect(box.isConnected).toBe(true);
    expect(box.value).toBe('The second one');
    // The one left behind is named.
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Created “New entity.*”\.$/));
  });

  it('back on the entry before its Lock answers, Edit and Lock wait for it, so nothing typed is closed over', async () => {
    const { api } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    await openEntry('Caterpillar');
    await openEntry('Alice');
    expect(screen.getByRole('button', { name: 'Edit this entry' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Lock entry' }).getAttribute('aria-busy')).toBe('true');
    press('Edit this entry');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    await answer();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unlock entry' })).not.toBeNull());
  });

  it('Edit stays held after the Lock answers until the entry is read back locked', async () => {
    const { api } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    await openEntry('Caterpillar');
    await openEntry('Alice');
    const read = held(api, 'guideEntities');
    await answer();
    expect(screen.getByRole('button', { name: 'Edit this entry' }).getAttribute('aria-disabled')).toBe('true');
    await read();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unlock entry' })).not.toBeNull());
  });

  it('focus waiting on Edit for a lock goes to Unlock when the lock lands', async () => {
    const { api } = await renderGuide();
    const answer = held(api, 'guideSetLocked');
    await openEntry('Alice');
    press('Lock entry');
    await openEntry('Caterpillar');
    await openEntry('Alice');
    screen.getByRole('button', { name: 'Edit this entry' }).focus();
    await answer();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Unlock entry' })));
  });

  const edit = () => press('Edit this entry');
  const actions: [string, Parameters<typeof held>[1], string, () => void | Promise<void>][] = [
    ['rescan', 'guideRescan', '“Alice” was not rescanned', () => void press('Rescan occurrences')],
    [
      'removing a relationship',
      'guideUnrelate',
      'The relationship of “Alice” with “White Rabbit” was not removed',
      () => {
        edit();
        fireEvent.click(screen.getAllByRole('button', { name: 'Remove relationship' })[0]!);
      },
    ],
    [
      'changing a relationship',
      'guideRelate',
      'The relationship of “Alice” with “White Rabbit” was not changed',
      () => {
        edit();
        const box = screen.getAllByRole('combobox', { name: 'Relationship' })[0]!;
        fireEvent.change(box, { target: { value: 'is wary of' } });
        fireEvent.blur(box);
      },
    ],
    [
      'adding a relationship',
      'guideRelate',
      'The relationship of “Alice” with “Caterpillar” was not added',
      async () => {
        edit();
        press('Add a relationship');
        const box = screen.getAllByRole('combobox', { name: 'Relationship' }).at(-1)!;
        fireEvent.change(box, { target: { value: 'is wary of' } });
        fireEvent.blur(box);
        fireEvent.click(screen.getByRole('button', { name: 'To: choose an entry' }));
        fireEvent.click(await screen.findByRole('option', { name: /Caterpillar/ }));
      },
    ],
    [
      'merge',
      'guideMerge',
      '“Caterpillar” was not merged into “Alice”',
      () => {
        edit();
        fireEvent.change(screen.getByRole('textbox', { name: 'Add a name' }), { target: { value: 'Caterpillar' } });
        press('Add name');
        press('Merge into this entry');
      },
    ],
    [
      'delete',
      'guideDelete',
      '“Alice” was not deleted',
      async () => {
        edit();
        press('Delete entry');
        fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete entry' }));
      },
    ],
    ['review', 'guideMarkReviewed', '“Alice” was not marked reviewed', () => void press('Mark reviewed')],
  ];

  it.each(actions)('%s that fails late names its entry and offers Open', async (_action, call, said, start) => {
    const { api, notify } = await renderGuide((api) => api.guideFlagReview('alice'));
    const answer = held(api, call);
    await openEntry('Alice');
    await start();
    // Off the page, which a move made under the delete question does too.
    fireEvent.click(screen.getByText('Leave'));
    await screen.findByText('Script page');
    await answer(new Error('The file is in use.'));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${said}: `)), 'error', expect.objectContaining({ label: 'Open' })),
    );
  });

  it('a speaker colour that fails to save late is kept with the entry’s text (#3447)', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideSetSpeakerColor');
    await openEntry('Alice');
    press('Edit this entry');
    fireEvent.click(screen.getByRole('radio', { name: /Rose/i }));
    press('Save changes to this entry');
    await waitFor(() => expect(api.guideSetSpeakerColor).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Leave'));
    const discard = screen.queryByRole('alertdialog');
    if (discard) fireEvent.click(within(discard).getByRole('button', { name: 'Keep editing' }));
    else {
      await screen.findByText('Script page');
      await answer(new Error('The file is in use.'));
      await waitFor(() => expect(notify).toHaveBeenCalled());
      const [said, tone, open, , , topic] = notify.mock.calls.at(-1)!;
      expect([said, tone, (open as { label: string }).label]).toEqual(['“Alice” was not saved: Error: The file is in use.', 'error', 'Open']);
      expect(topic).toContain('story-bible-entry:alice');
    }
  });

  it('a failure on an entry that has gone says which, with no Open', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideRescan');
    await openEntry('Alice');
    press('Rescan occurrences');
    await openEntry('Caterpillar');
    const rest = (await api.guideEntities()).filter((entry) => entry.id !== 'alice');
    vi.spyOn(api, 'guideEntities').mockResolvedValue(rest);
    await answer(new Error('That entry is not in the Story Bible any more.'));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^“Alice” was not rescanned: /), 'error', undefined));
  });

  it('a failure is said even when the list of entries never answers', async () => {
    const { api, notify } = await renderGuide();
    const answer = held(api, 'guideRescan');
    await openEntry('Alice');
    press('Rescan occurrences');
    await openEntry('Caterpillar');
    vi.spyOn(api, 'guideEntities').mockReturnValue(new Promise<never>(() => {}));
    await answer(new Error('The file is in use.'));
    await waitFor(
      () => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^“Alice” was not rescanned: /), 'error', expect.objectContaining({ label: 'Open' })),
      { timeout: 3_000 },
    );
  });

  // The class: a reload after an action that names an entry selects it, whatever the narrator has opened since.
  it('no action in the entry names an entry to open when it reloads', () => {
    expect(source.match(/\breload\([^)]/g)).toBeNull();
  });
});
