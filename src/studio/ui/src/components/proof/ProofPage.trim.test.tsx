// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_TRANSCRIPT } from '../../api/mockFixtures';
import { DAW_SETUPS } from '../../fixtures/daw';
import { CommandRouter } from '../../input/router';
import { OverlayHost } from '../../overlay/OverlayHost';
import { overlay } from '../../overlay/overlayService';
import { createMockDawClient } from '../../ports/daw';
import { PortOverrides } from '../../ports/usePort';
import { createJournal } from '../../studio/journal/createJournal';
import { StudioProvider } from '../../studio/StudioProvider';
import { TooltipProvider } from '../primitives/Tooltip';
import { inspectorFinding } from './inspector/testFinding';
import { TRIM_LABEL } from './inspector/TrimGap';
import { ProofPage } from './ProofPage';

afterEach(() => {
  cleanup();
  overlay.dismissUndo();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

// #4585: one press on Trim the gap trims in the DAW and decides the note, so it is one history entry with one message and one Undo.
describe('Trim the gap on the Proof page', () => {
  it('is one history entry and one message, and its Undo puts back the gap and the decision', async () => {
    const api = createMockApi();
    const gap = inspectorFinding({
      analyzer: 'pacing',
      category: 'pacing',
      source: { item_guid: 'g1' },
      time_range: { start: 20, end: 23 },
      manuscript: { chapter_id: 'chapter-1' },
      evidence: { duration_seconds: 3 },
    });
    let current = gap;
    vi.spyOn(api, 'findingsList').mockImplementation(async () => ({ findings: [current], total: 1 }));
    vi.spyOn(api, 'findingsGet').mockImplementation(async () => current);
    const review = vi.spyOn(api, 'findingsReview').mockImplementation(async (request) => {
      current = { ...current, review: { ...current.review, status: request.status!, note: request.note, ...(request.fix ? { fix: request.fix } : {}) } };
      return current;
    });
    const daw = createMockDawClient(DAW_SETUPS.reaper, {
      chapterIds: ['chapter-1'],
      candidateIds: [],
      findingIds: [],
      trimItems: { g1: { start: 0, length: 60 } },
    });
    const undoLast = vi.spyOn(daw, 'undoLast').mockResolvedValue({ ok: true, changed: true, message: 'Undid 1.', undoSteps: 0 });
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    render(
      <MemoryRouter initialEntries={['/proof?chapter=chapter-1']}>
        <ApiProvider api={api}>
          <PortOverrides clients={{ daw }}>
            <StudioProvider journal={journal}>
              <CommandRouter>
                <TooltipProvider>
                  <ProofPage
                    hasManuscript
                    projectFolder="/p"
                    transcript={WIRE_TRANSCRIPT}
                    notify={() => {}}
                    dawFileLinked
                    goTo={vi.fn()}
                    goToScript={vi.fn()}
                    goToBooth={vi.fn()}
                    goToEditing={vi.fn()}
                  />
                  <OverlayHost />
                </TooltipProvider>
              </CommandRouter>
            </StudioProvider>
          </PortOverrides>
        </ApiProvider>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    const trim = await screen.findByRole('button', { name: TRIM_LABEL });
    await waitFor(() => expect(trim.getAttribute('aria-disabled')).not.toBe('true'));
    await waitFor(() => expect((trim as HTMLButtonElement).disabled).toBe(false));
    await user.click(trim);
    await waitFor(() => expect(toastUndo).toHaveBeenCalled());

    const entries = await journal.entries();
    expect(entries.map((e) => e.label)).toEqual([expect.stringMatching(/^Trimmed the gap\. Decision “/)]);
    expect(toastUndo.mock.calls.map(([said]) => said)).toEqual([expect.stringMatching(/^Shortened 1 gap\. .* · /)]);

    await act(async () => expect(await journal.undo(entries[0]!.id)).toMatchObject({ ok: true }));
    expect(undoLast.mock.calls).toEqual([['cut_range', 1]]);
    expect(current.review.status).toBe('unreviewed');
    expect(review).toHaveBeenCalledTimes(2);
  });
});
