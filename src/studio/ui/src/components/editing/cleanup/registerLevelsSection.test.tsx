// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import * as overlayModule from '../../../overlay/overlayService';
import { drawSections } from '../drawer/drawerSections';
import { registerLevelsSection } from './registerLevelsSection';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// #4988: the drawer's section has its own way to the toasts, and it must not lose a message's Retry.
describe('Match levels in the Clean up drawer', () => {
  it('offers Retry on a listing that failed, and pressing it lists again', async () => {
    const user = userEvent.setup();
    const service = createOverlayService();
    vi.spyOn(overlayModule.overlay, 'toast').mockImplementation((text, options) => service.toast(text, options));
    const api = createMockApi({}, { daw: {} });
    const preview = vi.spyOn(api, 'levelMatchPreview').mockRejectedValueOnce(new Error('REAPER did not answer.'));
    const off = registerLevelsSection();
    const [section] = drawSections('cleanup', { chapterId: 'chapter-1' } as Parameters<typeof drawSections>[1]).filter(
      (drawn) => drawn.section.label === 'Match levels',
    );
    render(
      <ApiProvider api={api}>
        <OverlayProvider service={service}>{section!.node}</OverlayProvider>
      </ApiProvider>,
    );
    const match = await screen.findByRole('button', { name: 'Match levels…' });
    await waitFor(() => expect(match.getAttribute('aria-disabled')).toBeNull());
    await user.click(match);
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('alertdialog', { name: 'Match levels' })).toBeTruthy();
    expect(preview).toHaveBeenCalledTimes(2);
    off();
  });
});
