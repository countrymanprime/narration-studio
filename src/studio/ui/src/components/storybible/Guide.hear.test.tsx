// @vitest-environment jsdom
// The entry list's Hear button and Space play an entry's pronunciation with the host's preview, the same one the entry's own play button
// plays (SNB-D3). A voice that is not installed yet is asked about over the list, and the open entry stays as it is (#3495).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { CommandRouter } from '../../input/router';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { StudioProvider } from '../../studio/StudioProvider';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../studio/drafts/unsavedDrafts';
import { entryRows } from './entryTableTestKit';
import { Guide } from './Guide';

class PreviewAudio {
  currentTime = 0;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  play = vi.fn().mockResolvedValue(undefined);
  constructor(readonly src: string) {}
}
let audios: PreviewAudio[] = [];

beforeEach(() => {
  audios = [];
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() });
  vi.stubGlobal(
    'Audio',
    class extends PreviewAudio {
      constructor(src: string) {
        super(src);
        audios.push(this);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Stands in for the app shell: every guarded move asks here first, and goes ahead (as Discard & continue would). */
let asked = 0;
function Shell() {
  const { setShell } = useUnsavedDrafts();
  useEffect(() => {
    setShell({
      ask: (run) => {
        asked += 1;
        run();
      },
      go: () => {},
    });
    return () => setShell(null);
  }, [setShell]);
  return null;
}

async function renderGuide(ready = true) {
  asked = 0;
  window.localStorage.clear();
  const api = createMockApi();
  const preview = ready
    ? vi.spyOn(api, 'guidePreview').mockResolvedValue({ status: 'ready', audioBase64: 'UklGRg==', mimeType: 'audio/wav' })
    : vi.spyOn(api, 'guidePreview');
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayProvider>
            <UnsavedDraftsProvider>
              <Shell />
              <CommandRouter>
                <Guide notify={vi.fn()} goToManuscript={vi.fn()} />
              </CommandRouter>
            </UnsavedDraftsProvider>
          </OverlayProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findAllByText('Alice');
  return { api, preview };
}
const row = (name: string) => entryRows().find((r) => r.querySelector('[data-entry-name]')?.textContent === name)!;

describe('the-entry-list-plays-a-pronunciation', () => {
  it('plays the entry pressed, without opening it, and stops it on a second press', async () => {
    const { preview } = await renderGuide();
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop Hatter' })).toBeTruthy());
    expect(preview).toHaveBeenCalledWith('mad-hatter');
    expect(audios).toHaveLength(1);
    expect(row('Hatter').getAttribute('aria-selected')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Stop Hatter' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Hear Hatter' })).toBeTruthy());
    expect(audios[0]!.pause).toHaveBeenCalled();
  });

  it('plays another entry in place of the one playing', async () => {
    const { preview } = await renderGuide();
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop Hatter' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Hear Alice' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop Alice' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Hear Hatter' })).toBeTruthy();
    expect(preview).toHaveBeenLastCalledWith('alice');
    expect(audios).toHaveLength(2);
  });

  it('plays on Space on a row', async () => {
    const { preview } = await renderGuide();
    act(() => row('Hatter').focus());
    fireEvent.keyDown(row('Hatter'), { key: ' ' });
    await waitFor(() => expect(preview).toHaveBeenCalledWith('mad-hatter'));
  });

  it('asks about the missing voice over the list, without opening the entry pressed', async () => {
    await renderGuide(false);
    const hatter = row('Hatter');
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    expect(await screen.findByText(/This local voice is needed to play “Hatter”/)).toBeTruthy();
    expect(hatter.getAttribute('aria-selected')).toBe('false');
  });

  it('plays the name after the voice is downloaded, and Cancel plays nothing', async () => {
    const { api, preview } = await renderGuide(false);
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(audios).toHaveLength(0);
    vi.spyOn(api, 'ttsInstall').mockResolvedValue({ id: 'job', phase: 'success', message: '', percent: 100 } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    const download = await screen.findByRole('button', { name: 'Download voice' });
    preview.mockResolvedValue({ status: 'ready', audioBase64: 'UklGRg==', mimeType: 'audio/wav' });
    fireEvent.click(download);
    await waitFor(() => expect(audios).toHaveLength(1));
    expect(preview).toHaveBeenLastCalledWith('mad-hatter');
  });

  // #3495 F1: Hear only plays. It opens no entry, so it never asks about text typed in the open one.
  it('does not ask to leave when Hear is pressed on the entry already open and its voice is missing', async () => {
    await renderGuide(false);
    fireEvent.click(row('Alice'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this entry' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Alice B' } });
    asked = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Hear Alice' }));
    expect(await screen.findByText(/This local voice is needed to play “Alice”/)).toBeTruthy();
    expect(asked, 'nothing leaves, so nothing is asked').toBe(0);
    expect((screen.getByRole('textbox', { name: 'Name', hidden: true }) as HTMLInputElement).value).toBe('Alice B');
  });

  it('keeps the entry being edited, and asks nothing about its text, when Hear is pressed on another row whose voice is missing', async () => {
    await renderGuide(false);
    fireEvent.click(row('Alice'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this entry' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Alice B' } });
    asked = 0;
    const alice = row('Alice');
    fireEvent.click(screen.getByRole('button', { name: 'Hear Hatter' }));
    expect(await screen.findByText(/This local voice is needed to play “Hatter”/)).toBeTruthy();
    expect(asked).toBe(0);
    expect((screen.getByRole('textbox', { name: 'Name', hidden: true }) as HTMLInputElement).value).toBe('Alice B');
    expect(alice.getAttribute('aria-selected')).toBe('true');
  });

  it('does not ask to leave when the row of the entry already open is pressed again', async () => {
    await renderGuide(false);
    fireEvent.click(row('Alice'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit this entry' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Alice B' } });
    asked = 0;
    fireEvent.click(row('Alice'));
    expect(asked, 'the same entry stays open, so nothing is asked').toBe(0);
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Alice B');
  });

  it('asks nothing when Hear is pressed while a new entry is being named, and keeps that entry', async () => {
    await renderGuide(false);
    fireEvent.click(row('Alice'));
    fireEvent.click(await screen.findByRole('button', { name: 'Add entry' }));
    asked = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Hear Alice' }));
    expect(await screen.findByText(/This local voice is needed to play “Alice”/)).toBeTruthy();
    expect(asked).toBe(0);
  });
});
