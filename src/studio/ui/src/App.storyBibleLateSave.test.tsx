// @vitest-environment jsdom
// A Save that fails after the narrator has moved on gives the typed text back as an unsaved draft, through the shell's own leave question (#4540).
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import { SAVE_LIMIT_MS } from './studio/drafts/unsavedDrafts';
import { entryRows, rowName } from './components/storybible/entryTableTestKit';
import { CommandRouter } from './input/router';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';

configure({ asyncUtilTimeout: 12_000 });
beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
});
afterEach(cleanup);

const nav = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]!);
const heading = (name: string) => screen.queryByRole('heading', { level: 2, name });
const row = (name: string) => fireEvent.click(entryRows().find((found) => rowName(found) === name)!);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }), { detail: 1 });
const description = () => screen.getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement;
const answerQuestion = async (name: string) => {
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Unsaved changes' })).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
};

/** Types in Alice, saves with the answer held, and leaves her by Discard & continue; answers the call that fails the save. */
async function leaveASaveOut(leave: () => void, api = createMockApi()) {
  let fail: () => void = () => undefined;
  const gate = new Promise<void>((_, reject) => (fail = () => reject(new Error('The file is in use.'))));
  const real = api.guideEdit.bind(api);
  const edit = vi.spyOn(api, 'guideEdit').mockImplementationOnce(async () => gate);
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Production' });
  nav('Story Bible');
  await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
  row('Alice');
  await waitFor(() => expect(heading('Alice')).not.toBeNull());
  press('Edit this entry');
  fireEvent.change(description(), { target: { value: 'Falls a very long way.' } });
  press('Save changes to this entry');
  leave();
  await answerQuestion('Discard & continue');
  edit.mockImplementation(real);
  return { fail: () => act(async () => fail()), edit };
}
const openFromMessage = async () => fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
const expectTextBack = async () => {
  await waitFor(() => expect(heading('Alice')).not.toBeNull());
  await waitFor(() => expect(description().value).toBe('Falls a very long way.'));
};

describe('a Save that fails late gives the typed text back (#4540)', () => {
  it('asks before dropping what is typed in the entry open now, then shows Alice with the text, still unsaved', async () => {
    const { fail, edit } = await leaveASaveOut(() => row('Caterpillar'));
    await waitFor(() => expect(heading('Caterpillar')).not.toBeNull());
    press('Edit this entry');
    fireEvent.change(description(), { target: { value: 'Sits on a mushroom.' } });
    await fail();
    expect(description().value).toBe('Sits on a mushroom.');
    await openFromMessage();
    await answerQuestion('Keep editing');
    expect(description().value).toBe('Sits on a mushroom.');
    row('Alice');
    await answerQuestion('Discard & continue');
    await expectTextBack();
    nav('Production');
    await answerQuestion('Save & continue');
    await waitFor(() => expect(edit).toHaveBeenLastCalledWith('alice', expect.objectContaining({ description: 'Falls a very long way.' })));
    // Saved: nothing is kept, so she opens read-only next time.
    nav('Story Bible');
    await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
    row('Alice');
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
  });

  it('keeps the text while the narrator is on another page, and Open brings it back', async () => {
    const { fail } = await leaveASaveOut(() => nav('Production'));
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    await fail();
    await openFromMessage();
    await expectTextBack();
    await waitFor(() => expect(screen.queryByText(/“Alice” was not saved/)).toBeNull());
  });

  it('text discarded after it came back stays discarded', async () => {
    const { fail } = await leaveASaveOut(() => nav('Production'));
    await fail();
    await openFromMessage();
    await expectTextBack();
    press('Discard changes');
    nav('Production');
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    nav('Story Bible');
    await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
    row('Alice');
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
  });

  it('the row says Not saved while the text is only kept', async () => {
    const { fail } = await leaveASaveOut(() => row('Caterpillar'));
    await fail();
    await waitFor(() => expect(within(entryRows().find((found) => rowName(found) === 'Alice')!).queryByText('Not saved')).not.toBeNull());
    row('Alice');
    await expectTextBack();
    await waitFor(() => expect(screen.queryByText('Not saved')).toBeNull());
  });

  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('a reload with text only kept is asked about by the browser', async () => {
    const api = createMockApi();
    const guard = vi.spyOn(api, 'windowCloseGuard');
    const { fail } = await leaveASaveOut(() => nav('Production'), api);
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    expect(closing()).toBe(false);
    await fail();
    await waitFor(() => expect(closing()).toBe(true));
    // What tells the host to ask before it closes the desktop window.
    await waitFor(() => expect(guard).toHaveBeenLastCalledWith(true));
  });

  it.each(['Keep editing', 'Discard & continue'])('switching the project with text only kept asks: %s', async (answer) => {
    const { fail } = await leaveASaveOut(() => nav('Production'));
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    await fail();
    await screen.findByRole('button', { name: 'Open' });
    fireEvent.click(within(screen.getAllByRole('banner')[0]!).getByRole('button', { name: /, switch project$/ }));
    const question = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    expect(question.textContent).toContain('Your changes to Alice were not saved. Discard them before leaving?');
    fireEvent.click(within(question).getByRole('button', { name: answer }));
    if (answer === 'Keep editing') await expectTextBack();
    else {
      await screen.findByRole('heading', { name: 'Choose your project' });
      expect(closing()).toBe(false);
    }
  });

  it('a new entry that was not created comes back from its message with the name typed', async () => {
    const api = createMockApi();
    let fail: () => void = () => undefined;
    const gate = new Promise<never>((_, reject) => (fail = () => reject(new Error('The file is in use.'))));
    vi.spyOn(api, 'guideCreate').mockImplementationOnce(() => gate);
    render(
      <ThemeProvider>
        <ApiProvider api={api}>
          <CommandRouter>
            <App />
          </CommandRouter>
        </ApiProvider>
      </ThemeProvider>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    nav('Story Bible');
    await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
    press('Add entry');
    fireEvent.change(await screen.findByDisplayValue('New entity'), { target: { value: 'Dodo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose category' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Character/ }));
    row('Alice');
    await answerQuestion('Discard & continue');
    await act(async () => fail());
    await openFromMessage();
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Dodo'));
    // Held again, so leaving asks.
    nav('Production');
    await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
  });

  it('Open from a message sent before the page was left asks about what is typed in the entry open now', async () => {
    const { fail } = await leaveASaveOut(() => nav('Production'));
    nav('Story Bible');
    await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
    row('Caterpillar');
    await waitFor(() => expect(heading('Caterpillar')).not.toBeNull());
    press('Edit this entry');
    fireEvent.change(description(), { target: { value: 'Sits on a mushroom.' } });
    await fail();
    await openFromMessage();
    await answerQuestion('Keep editing');
    expect(description().value).toBe('Sits on a mushroom.');
  });

  it('the message goes when the row, not Open, brings the text back, and when a question drops it', async () => {
    const first = await leaveASaveOut(() => row('Caterpillar'));
    await first.fail();
    await screen.findByText(/“Alice” was not saved/);
    row('Alice');
    await expectTextBack();
    await waitFor(() => expect(screen.queryByText(/“Alice” was not saved/)).toBeNull());
  });

  it('Discard & continue drops only what the question named, then asks about what was kept since', async () => {
    const { fail, edit } = await leaveASaveOut(() => row('Caterpillar'));
    let failSecond: () => void = () => undefined;
    edit.mockImplementationOnce(() => new Promise<never>((_, reject) => (failSecond = () => reject(new Error('The file is in use.')))));
    await waitFor(() => expect(heading('Caterpillar')).not.toBeNull());
    press('Edit this entry');
    fireEvent.change(description(), { target: { value: 'Sits on a mushroom.' } });
    press('Save changes to this entry');
    nav('Production');
    await answerQuestion('Discard & continue');
    await fail();
    await screen.findByText(/“Alice” was not saved/);
    fireEvent.click(within(screen.getAllByRole('banner')[0]!).getByRole('button', { name: /, switch project$/ }));
    const question = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    expect(question.textContent).toContain('Your changes to Alice were not saved.');
    await act(async () => failSecond());
    await screen.findByText(/“Caterpillar” was not saved/);
    expect(question.textContent).not.toContain('Caterpillar');
    fireEvent.click(within(question).getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() => expect(screen.getByRole('alertdialog').textContent).toContain('Your changes to Caterpillar were not saved.'));
    expect(screen.queryByText(/“Alice” was not saved/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Choose your project' })).toBeNull();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard & continue' }));
    await screen.findByRole('heading', { name: 'Choose your project' });
  });

  it('a window close takes the place of the project switch question, so the close is answered', async () => {
    const api = createMockApi();
    let close: (request: object) => void = () => undefined;
    api.subscribeWindowCloseRequested = (listener) => {
      close = listener as (request: object) => void;
      return () => {};
    };
    const answered = vi.spyOn(api, 'windowCloseAnswer');
    const { fail } = await leaveASaveOut(() => nav('Production'), api);
    await fail();
    await screen.findByText(/“Alice” was not saved/);
    fireEvent.click(within(screen.getAllByRole('banner')[0]!).getByRole('button', { name: /, switch project$/ }));
    await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    act(() => close({}));
    await waitFor(() => expect(screen.getAllByRole('alertdialog')).toHaveLength(1));
    await answerQuestion('Discard & continue');
    await waitFor(() => expect(answered).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('heading', { name: 'Choose your project' })).toBeNull();
  });

  /** Back on Alice after Discard & continue: she opens read-only, with her saved text. */
  const editAliceAgain = async (text: string) => {
    row('Alice');
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    press('Edit this entry');
    fireEvent.change(description(), { target: { value: text } });
  };

  it('a failure that answers after a later save keeps nothing', async () => {
    const { fail } = await leaveASaveOut(() => row('Caterpillar'));
    await editAliceAgain('Saved the second time.');
    press('Save changes to this entry');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull());
    await fail();
    await screen.findByText(/“Alice” was not saved/);
    expect(screen.queryByText('Not saved')).toBeNull();
  });

  it('a field typed in since is left as it is', async () => {
    const { fail } = await leaveASaveOut(() => row('Caterpillar'));
    await editAliceAgain('Typed after coming back.');
    await fail();
    await screen.findByText(/“Alice” was not saved/);
    await waitFor(() => expect(screen.queryByText('Not saved')).toBeNull());
    expect(description().value).toBe('Typed after coming back.');
  });

  it('a save the leave question started keeps nothing once the narrator has discarded', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = createMockApi();
      let fail: () => void = () => undefined;
      vi.spyOn(api, 'guideEdit').mockImplementationOnce(() => new Promise<never>((_, reject) => (fail = () => reject(new Error('The file is in use.')))));
      render(
        <ThemeProvider>
          <ApiProvider api={api}>
            <CommandRouter>
              <App />
            </CommandRouter>
          </ApiProvider>
        </ThemeProvider>,
      );
      await screen.findByRole('heading', { level: 1, name: 'Production' });
      nav('Story Bible');
      await waitFor(() => expect(entryRows().length).toBeGreaterThan(1));
      await editAliceAgain('Falls a very long way.');
      row('Caterpillar');
      fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Unsaved changes' })).getByRole('button', { name: 'Save & continue' }));
      await act(() => vi.advanceTimersByTimeAsync(SAVE_LIMIT_MS));
      await answerQuestion('Discard & continue');
      await act(async () => fail());
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(screen.queryByText('Not saved')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
