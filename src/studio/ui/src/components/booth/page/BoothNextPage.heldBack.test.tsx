// @vitest-environment jsdom
// A Booth drawn while a held Back is still being put back reads the address of the entry behind as its own. Once history is here again it takes keys (#4317).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../../overlay/overlayService';
import { HISTORY_RESTORED } from '../../../pageBoundaryKey';
import { forgetAppTake } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

afterEach(() => {
  cleanup();
  forgetAppTake();
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
});

describe('a Booth drawn while history is away', () => {
  it('starts a take from Space once history is back on its own entry', async () => {
    window.history.replaceState(null, '', '/script');
    const daw = dawFor('reaper');
    const recordStart = vi.spyOn(daw, 'recordStart');
    render(
      <BoothHost api={pageApi()} daw={daw} journal={newJournal()} overlay={createOverlayService()}>
        <BoothNextPage hasManuscript navigate={vi.fn()} />
      </BoothHost>,
    );
    await screen.findByText('Nobody', { exact: false });
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    window.history.replaceState(null, '', '/booth');
    act(() => void window.dispatchEvent(new Event(HISTORY_RESTORED)));
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await waitFor(() => expect(recordStart).toHaveBeenCalledTimes(1));
  });
});
