// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { ChapterTagsDialog } from './ChapterTagsDialog';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { NarrationApi } from '../../types';

afterEach(cleanup);

function renderDialog(overrides: Partial<NarrationApi> = {}, initial: Parameters<typeof createMockApi>[1] = {}, onClose = vi.fn()) {
  const api = createMockApi(overrides, initial);
  render(
    <ApiProvider api={api}>
      <ChapterTagsDialog onClose={onClose} />
    </ApiProvider>,
  );
  return { api, onClose };
}

const footerButton = (name: string) => screen.getAllByRole('button', { name }).find((button) => button.closest('[data-dialog-actions]'));

describe('ChapterTagsDialog', () => {
  it('says to prepare a chapter render first when none is configured', async () => {
    renderDialog();
    expect(await screen.findByText(/No chapter render is configured yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Embed chapter tags' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('lists the known chapters and requires a destination and the confirm checkbox before embedding', async () => {
    const user = userEvent.setup();
    renderDialog({}, { chapterTags: 'ready' });

    expect(await screen.findByText('Chapter 1')).toBeTruthy();
    expect(screen.getByText('Chapter 2')).toBeTruthy();
    const embedButton = screen.getByRole('button', { name: 'Embed chapter tags' }) as HTMLButtonElement;
    expect(embedButton.getAttribute('aria-disabled')).toBe('true');

    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice\\Alice.mp3');
    expect(embedButton.getAttribute('aria-disabled')).toBe('true'); // still unconfirmed

    await user.click(screen.getByText(/I understand this writes a new file/));
    expect(embedButton.getAttribute('aria-disabled')).toBeNull();
  });

  it('embeds and reports the new file path', async () => {
    const user = userEvent.setup();
    const { api } = renderDialog({}, { chapterTags: 'ready' });
    const embedSpy = vi.spyOn(api, 'chapterTagsEmbed');

    await screen.findByText('Chapter 1');
    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice\\Alice.mp3');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));

    await waitFor(() => expect(embedSpy).toHaveBeenCalledWith('C:\\Books\\Alice\\Alice.mp3'));
    expect(await screen.findByText(/Wrote C:\\Books\\Alice\\renders\\Alice in Wonderland\.chapters\.mp3/)).toBeTruthy();
  });

  it('shows a not-rendered chapter and keeps the embed action disabled', async () => {
    renderDialog({}, { chapterTags: 'not-rendered' });
    expect(await screen.findByText('Not rendered yet')).toBeTruthy();
    expect(screen.getByText(/Press Render in REAPER first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Embed chapter tags' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('shows an error from a failed embed', async () => {
    const user = userEvent.setup();
    renderDialog({}, { chapterTags: 'ready', chapterTagsEmbedAlwaysErrors: true });

    await screen.findByText('Chapter 1');
    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice\\Alice.mp3');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((alert) => alert.textContent?.includes('could not write chapter tags'))).toBe(true);
  });

  it('never touches the source render or per-chapter files - the API surface has no delete or overwrite method for either', () => {
    const { api } = renderDialog();
    const chapterTagsNamed = Object.keys(api).filter((name) => /chapterTags/i.test(name));
    expect(chapterTagsNamed.sort()).toEqual(['chapterTagsEmbed', 'chapterTagsPreview']);
  });

  // Alignment audit ENX-28: after the copy was written, Embed stayed the full-strength action.
  it('makes Done the primary once the tagged copy is written', async () => {
    const user = userEvent.setup();
    renderDialog({}, { chapterTags: 'ready' });
    await screen.findByText('Chapter 1');
    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice\\renders\\Alice in Wonderland.mp3');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(footerButton('Embed chapter tags')!);
    await screen.findByText(/^Wrote /);
    expect(footerButton('Done')?.className).toContain('bg-[var(--accent)]');
  });

  // Follow-up to #2829 (qa-breaker / narrator findings on the Embed dialog).
  it('says it is reading the last chapter render while the preview is on its way, not that none is configured', async () => {
    renderDialog({ chapterTagsPreview: () => new Promise(() => {}) });
    expect(await screen.findByText(/Reading your last chapter render/)).toBeTruthy();
    expect(screen.queryByText(/No chapter render is configured yet/)).toBeNull();
  });

  it('embeds into the path without the spaces around it', async () => {
    const user = userEvent.setup();
    const { api } = renderDialog({}, { chapterTags: 'ready' });
    const embedSpy = vi.spyOn(api, 'chapterTagsEmbed');
    await screen.findByText('Chapter 1');
    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), '  C:\\Books\\Alice.mp3  ');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
    await waitFor(() => expect(embedSpy).toHaveBeenCalledWith('C:\\Books\\Alice.mp3'));
  });

  it("draws one Close button (the header's); the action row says Cancel", async () => {
    renderDialog({}, { chapterTags: 'ready' });
    await screen.findByText('Chapter 1');
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(footerButton('Cancel')).toBeTruthy();
  });

  it('Escape closes the dialog while nothing is being written', async () => {
    const user = userEvent.setup();
    const { onClose } = renderDialog({}, { chapterTags: 'ready' });
    await screen.findByText('Chapter 1');
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps focus on the Embed button while it writes', async () => {
    const user = userEvent.setup();
    renderDialog({ chapterTagsEmbed: () => new Promise(() => {}) }, { chapterTags: 'ready' });
    await screen.findByText('Chapter 1');
    await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice.mp3');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Embed chapter tags' }));
  });

  it('a host that never answers does not trap the dialog: it says so, frees Embed and Close, and Escape works again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { onClose } = renderDialog({ chapterTagsEmbed: () => new Promise(() => {}) }, { chapterTags: 'ready' });
      await screen.findByText('Chapter 1');
      await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice.mp3');
      await user.click(screen.getByText(/I understand this writes a new file/));
      await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
      await user.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => void vi.advanceTimersByTime(61_000));
      expect((await screen.findAllByRole('alert')).some((alert) => /did not answer/.test(alert.textContent ?? ''))).toBe(true);
      expect(footerButton('Cancel')?.hasAttribute('disabled')).toBe(false);
      expect(footerButton('Embed chapter tags')?.getAttribute('aria-busy')).not.toBe('true');
      await user.keyboard('{Escape}');
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // qa-breaker findings on the dialog.
  it('gives up on a silent preview and offers Check again, which asks the host once more', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const preview = vi.fn(() => new Promise<never>(() => {}));
      renderDialog({ chapterTagsPreview: preview });
      expect(preview).toHaveBeenCalledTimes(1);
      await act(async () => void vi.advanceTimersByTime(16_000));
      expect((await screen.findAllByRole('alert')).some((alert) => /did not answer/.test(alert.textContent ?? ''))).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Check again' }));
      expect(preview).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a path typed after the deadline is still asked about when the first copy then arrives (#4826)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      let answer: (result: { outputPath: string }) => void = () => {};
      const { onClose } = renderDialog({ chapterTagsEmbed: () => new Promise((resolve) => (answer = resolve)) }, { chapterTags: 'ready' });
      await screen.findByText('Chapter 1');
      const path = screen.getByLabelText('Combined book MP3 to add chapters to');
      await user.type(path, 'C:\\Books\\Alice.mp3');
      await user.click(screen.getByText(/I understand this writes a new file/));
      await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
      await act(async () => void vi.advanceTimersByTime(61_000));
      await user.clear(path);
      await user.type(path, 'C:\\Books\\Other.mp3');
      await act(async () => answer({ outputPath: 'C:\\Books\\Alice.chapters.mp3' }));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(overlay.getSnapshot().dialogs.map((entry) => (entry.spec as { title: string }).title)).toEqual(['Discard what you entered?']));
      expect(onClose).not.toHaveBeenCalled();
      act(() => overlay.dismissDialogs());
    } finally {
      vi.useRealTimers();
    }
  });

  it('after the deadline a late success still shows the written path, and Embed is held while that call is outstanding', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      let answer: (result: { outputPath: string }) => void = () => {};
      const embed = vi.fn(() => new Promise<{ outputPath: string }>((resolve) => (answer = resolve)));
      renderDialog({ chapterTagsEmbed: embed }, { chapterTags: 'ready' });
      await screen.findByText('Chapter 1');
      await user.type(screen.getByLabelText('Combined book MP3 to add chapters to'), 'C:\\Books\\Alice.mp3');
      await user.click(screen.getByText(/I understand this writes a new file/));
      await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
      await act(async () => void vi.advanceTimersByTime(61_000));
      await screen.findAllByRole('alert');
      // A second press while the first call is still out would start a second write to the same file.
      await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
      expect(embed).toHaveBeenCalledTimes(1);
      await act(async () => answer({ outputPath: 'C:\\Books\\Alice.chapters.mp3' }));
      expect(await screen.findByText(/Wrote C:\\Books\\Alice\.chapters\.mp3/)).toBeTruthy();
      expect(screen.queryAllByRole('alert').some((alert) => /did not answer/.test(alert.textContent ?? ''))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the written path when the destination or the confirmation changes', async () => {
    const user = userEvent.setup();
    renderDialog({}, { chapterTags: 'ready' });
    await screen.findByText('Chapter 1');
    const path = screen.getByLabelText('Combined book MP3 to add chapters to');
    await user.type(path, 'C:\\Books\\Alice.mp3');
    await user.click(screen.getByText(/I understand this writes a new file/));
    await user.click(screen.getByRole('button', { name: 'Embed chapter tags' }));
    await screen.findByText(/^Wrote /);
    await user.type(path, 'x');
    expect(screen.queryByText(/^Wrote /)).toBeNull();
  });
});
