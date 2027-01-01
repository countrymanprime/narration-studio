// @vitest-environment jsdom
import { StudioProvider } from '../../../studio/StudioProvider';
import { createJournal } from '../../../studio/journal/createJournal';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { overlay } from '../../../overlay/overlayService';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import type { DawClient } from '../../../ports';
import { PortOverrides } from '../../../ports/usePort';
import type { Finding } from '../../../types';
import { TRIM_LABEL, TrimGap, trimmableGap } from './TrimGap';
import { inspectorFinding } from './testFinding';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A 3 s gap the pacing check found at 20 s of chapter-1, on item g1. */
const gap = (overrides: Partial<Finding> = {}) =>
  inspectorFinding({
    analyzer: 'pacing',
    category: 'pacing',
    source: { item_guid: 'g1' },
    time_range: { start: 20, end: 23 },
    manuscript: { chapter_id: 'chapter-1' },
    evidence: { duration_seconds: 3 },
    ...overrides,
  });

function setup(finding: Finding, setupId: DawSetupId = 'reaper', given: { journal?: ReturnType<typeof createJournal>; onTrimmed?: () => void } = {}) {
  const daw: DawClient = createMockDawClient(DAW_SETUPS[setupId], {
    chapterIds: ['chapter-1'],
    candidateIds: [],
    findingIds: [],
    trimItems: { g1: { start: 0, length: 60 } },
  });
  const trimRange = vi.spyOn(daw, 'trimRange');
  const onTrimmed = vi.fn(given.onTrimmed);
  const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
  const undoLast = vi.spyOn(daw, 'undoLast').mockResolvedValue({ ok: true, changed: true, message: 'Undid 1.', undoSteps: 0 });
  render(
    <ApiProvider api={createMockApi()}>
      <PortOverrides clients={{ daw }}>
        <StudioProvider journal={given.journal ?? createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' })}>
          <TrimGap finding={finding} inert={false} onTrimmed={onTrimmed} />
        </StudioProvider>
      </PortOverrides>
    </ApiProvider>,
  );
  return { trimRange, onTrimmed, toastUndo, undoLast };
}

const trim = () => screen.getByRole('button', { name: TRIM_LABEL });
const on = () => trim().getAttribute('aria-disabled') !== 'true' && !(trim() as HTMLButtonElement).disabled;

describe('trim-the-gap-on-proof', () => {
  it('is offered for a gap note not decided yet, and for nothing else', () => {
    expect(trimmableGap(gap())).toBe(true);
    expect(trimmableGap(gap({ review: { status: 'deferred' } }))).toBe(false);
    expect(trimmableGap(inspectorFinding())).toBe(false);
  });

  it('trims a single gap as one DAW change through Editing’s gap operation, then decides the note', async () => {
    const t = setup(gap());
    await waitFor(() => expect(on()).toBe(true));
    await userEvent.click(trim());
    await waitFor(() => expect(t.trimRange).toHaveBeenCalledOnce());
    expect(t.trimRange).toHaveBeenCalledWith(expect.objectContaining({ chapterId: 'chapter-1', itemId: 'g1', start: 21.2, end: 23 }));
    await waitFor(() => expect(t.onTrimmed).toHaveBeenCalledOnce());
    expect(screen.getByRole('status').textContent).toBe('Shortened 1 gap.');
    // #4585: the message carries the app's own Undo, which takes the trim back in the DAW.
    const [said, undo] = t.toastUndo.mock.calls[0]!;
    expect(said).toBe('Shortened 1 gap.');
    await act(async () => void (await undo()));
    expect(t.undoLast.mock.calls).toEqual([['cut_range', 1]]);
  });

  it('records nothing once another project opened while the note was being decided', async () => {
    let open = true;
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this', projectMark: () => () => open });
    const t = setup(gap(), 'reaper', {
      journal,
      onTrimmed: () => {
        open = false;
      },
    });
    await waitFor(() => expect(on()).toBe(true));
    await userEvent.click(trim());
    expect((await screen.findByRole('alert')).textContent).toContain('Another project opened');
    expect(await journal.entries()).toEqual([]);
    expect(t.toastUndo).not.toHaveBeenCalled();
  });

  it('is off where the DAW cannot cut a range now', async () => {
    const t = setup(gap(), 'reaper-off');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(on()).toBe(false);
    await userEvent.click(trim());
    expect(t.trimRange).not.toHaveBeenCalled();
  });

  it('is off for a gap already at the limit', async () => {
    const t = setup(gap({ time_range: { start: 20, end: 21 }, evidence: { duration_seconds: 1 } }));
    await waitFor(() => expect(screen.getByRole('button', { name: TRIM_LABEL })).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(on()).toBe(false);
    expect(t.trimRange).not.toHaveBeenCalled();
  });
});
