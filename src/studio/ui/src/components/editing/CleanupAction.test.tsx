// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CleanupAction } from './CleanupAction';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import { createJournal, type Journal } from '../../studio/journal/createJournal';
import { StudioProvider } from '../../studio/StudioProvider';

afterEach(cleanup);

const chapterId = 'chapter-1';

type Initial = Parameters<typeof createMockApi>[1];

function renderAction(initial: Initial = {}, journal?: Journal) {
  const api = createMockApi({}, initial);
  const notify = vi.fn();
  render(
    <ApiProvider api={api}>
      {journal ? (
        <StudioProvider journal={journal}>
          <CleanupAction chapterId={chapterId} notify={notify} />
        </StudioProvider>
      ) : (
        <CleanupAction chapterId={chapterId} notify={notify} />
      )}
    </ApiProvider>,
  );
  return { api, notify };
}

describe('CleanupAction', () => {
  it('is disabled with the DAW’s own sentence while REAPER is not answering', async () => {
    renderAction({ daw: { reachable: false } });
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBe('true'));
  });

  // R3PR1-23: the reason the button is off is printed under it, not only in its hint.
  it('prints why Match levels is off under the button', async () => {
    renderAction({ daw: { reachable: false } });
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBe('true'));
    const reason = document.getElementById(match.getAttribute('aria-describedby')!)!.textContent!;
    expect(screen.getAllByText(reason).some((node) => !node.classList.contains('sr-only'))).toBe(true);
  });

  // SN-E9: silence trim moved to the Editing page's Clean up tab; item gain stays here, the mock having no equivalent.
  it('editing-check-panel-keeps-what-the-drawer-does-not-replace: offers item gain and no silence trim', async () => {
    renderAction();
    await screen.findByRole('button', { name: 'Match levels…' });
    expect(screen.queryByRole('button', { name: /Trim silence/ })).toBeNull();
  });

  // #4972: the panel is drawn anew when it is opened again, and must still know the first match has not answered.
  it('does not send a second match from a panel drawn while the first is still out', async () => {
    const user = userEvent.setup();
    const api = createMockApi({}, {});
    let answer: () => void = () => {};
    const apply = vi.spyOn(api, 'levelMatchApply').mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ changed: [], stale: [] }))));
    const action = (
      <ApiProvider api={api}>
        <CleanupAction chapterId={chapterId} notify={vi.fn()} />
      </ApiProvider>
    );
    render(action);
    await user.click(await screen.findByRole('button', { name: 'Match levels…' }));
    await user.click(await screen.findByRole('button', { name: 'Match' }));
    cleanup();
    render(action);
    await user.click(await screen.findByRole('button', { name: 'Match levels…' }));
    const again = await screen.findByRole('button', { name: 'Match' });
    expect(again.getAttribute('aria-disabled')).toBe('true');
    await user.click(again);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('This chapter’s levels are still being matched.');
    answer();
    // Its figures were read before that run, so it is asked afresh.
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('reads a failed listing again by itself, then asks Retry or Cancel', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(true);
    const { api } = renderAction({ daw: {} });
    const failure = new Error('REAPER did not answer.');
    const preview = vi.spyOn(api, 'levelMatchPreview').mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    expect(await screen.findByRole('alertdialog', { name: 'Match levels' })).toBeTruthy();
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'The levels could not be read', body: 'REAPER did not answer.', confirmLabel: 'Retry' }),
    );
    expect(preview).toHaveBeenCalledTimes(3);
  });

  // #4988: what could not be judged is said as information, never as an error and never as "already level".
  it.each([
    [{ unchecked: 2 }, 'No level was changed: 2 items could not be checked. Save the project in REAPER and try again.'],
    [{ unchecked: 1, silent: 1 }, 'No level was changed: 2 items could not be checked. Save the project in REAPER and try again.'],
    [{ silent: 1 }, 'No level was changed. 1 item is turned all the way down and was left as it is.'],
    [{ silent: 2 }, 'No level was changed. 2 items are turned all the way down and were left as they are.'],
  ])('with nothing to change and %o not judged, says so', async (counts, sentence) => {
    const user = userEvent.setup();
    const { api, notify } = renderAction({ daw: {} });
    vi.spyOn(api, 'levelMatchPreview').mockResolvedValue({ candidates: [], ...counts });
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    await waitFor(() => expect(notify).toHaveBeenCalledWith(sentence, 'info'));
  });

  it('says in the question how many more items are left as they are', async () => {
    const user = userEvent.setup();
    const { api } = renderAction({ daw: {} });
    vi.spyOn(api, 'levelMatchPreview').mockResolvedValue({ candidates: [{ itemGuid: 'a', deltaDb: 1 }], unchecked: 1, silent: 1 });
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    expect((await screen.findByRole('alertdialog')).textContent).toContain('2 more items could not be checked and are left as they are.');
  });

  it('previews then matches the linked track’s item levels', async () => {
    const user = userEvent.setup();
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    const { api, notify } = renderAction({ daw: {} }, journal);
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);

    const dialog = await screen.findByRole('alertdialog', { name: 'Match levels' });
    // R3PR1-22, XPR1-29: one item "differs", and no unit is left alone on a line.
    expect(dialog.textContent).toMatch(/1 item on this chapter's linked track differs from -20\u00a0dBFS RMS by more than 2\u00a0dB\./);
    expect(dialog.textContent).toContain('A volume you set on it by hand is replaced.');

    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Match' }));
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Matched levels on 1 item.', expect.any(Function), { entry: expect.any(Number) }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // The message's Undo takes back the DAW's one level-match point.
    expect(await api.dawLastAction('level_match')).toBe('this');
    await act(async () => expect(await toastUndo.mock.calls[0]![1]()).toMatchObject({ ok: true }));
    expect(await api.dawLastAction('level_match')).not.toBe('this');
    expect(await journal.entries()).toEqual([]);
    toastUndo.mockRestore();

    // A second preview finds nothing left to match (the host refuses it in its own words): that is the answer "already level", not a failure (#2827;
    // the test used to expect the host's sentence as an error toast).
    await user.click(screen.getByRole('button', { name: 'Match levels…' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/already within 2\u00a0dB of -20\u00a0dBFS RMS\./), 'info'));
  });

  it('an empty candidate list says every item is already level and opens no dialog', async () => {
    const user = userEvent.setup();
    const { api, notify } = renderAction({ daw: {} });
    vi.spyOn(api, 'levelMatchPreview').mockResolvedValue({ candidates: [] } as never);
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/already within/), 'info'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('a match that changed nothing says so, and counts the items that moved on', async () => {
    const user = userEvent.setup();
    const { api, notify } = renderAction({ daw: {} });
    vi.spyOn(api, 'levelMatchApply').mockResolvedValue({ changed: [], stale: [{ item: 'g1' }, { item: 'g2' }] } as never);
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    await user.click(await screen.findByRole('button', { name: 'Match' }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^No item's level was changed\. 2 items changed in REAPER since the preview/), 'error'),
    );
  });

  it('a chapter change closes an open preview, so Match never applies to a chapter it did not preview', async () => {
    const user = userEvent.setup();
    const api = createMockApi({}, { daw: {} });
    const apply = vi.spyOn(api, 'levelMatchApply');
    const notify = vi.fn();
    const tree = (id: string) => (
      <ApiProvider api={api}>
        <CleanupAction chapterId={id} notify={notify} />
      </ApiProvider>
    );
    const { rerender } = render(tree('chapter-1'));
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    await screen.findByRole('alertdialog', { name: 'Match levels' });
    rerender(tree('chapter-2'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });
});
