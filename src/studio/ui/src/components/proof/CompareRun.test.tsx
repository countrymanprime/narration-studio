// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearToasts, failTwiceMore, fakeClock, findToast, toastTexts } from '../../fixtures/toasts';
import { OVERDUE_MS } from '../primitives/overdue';
import { overlay } from '../../overlay/overlayService';
import { CompareRun } from './CompareRun';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_TRANSCRIPT } from '../../api/mockFixtures';
import { WIRE_DISCREPANCIES } from '../../api/mockFixtures';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.restoreAllMocks();
});

describe('CompareRun actions that answer late or fail', () => {
  it('Cancel says it was heard, ignores a second press, and reports a cancel the host refuses', async () => {
    const hang = vi.fn(() => new Promise<void>(() => {}));
    const notify = vi.fn();
    const { unmount } = render(
      <ApiProvider api={createMockApi({ transcriptCancel: hang })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'running' }}
          notify={notify}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    fireEvent.click(cancel);
    await waitFor(() => expect(cancel.getAttribute('aria-busy')).toBe('true'));
    expect(hang).toHaveBeenCalledTimes(1);
    unmount();

    render(
      <ApiProvider api={createMockApi({ transcriptCancel: () => Promise.reject(new Error('the comparison already ended')) })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'running' }}
          notify={notify}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('the comparison already ended'), 'error'));
  });
});

describe('CompareRun second presses (#3318)', () => {
  const props = {
    chapterTitle: 'Chapter 1',
    notify: vi.fn(),
    dawFileLinked: true,
    reviewingLast: false,
    onReviewLast: vi.fn(),
    onCloseLast: vi.fn(),
    foundHere: 0,
  };
  const exported = (phase: 'idle' | 'exporting' | 'complete', rows = WIRE_DISCREPANCIES) => ({
    ...WIRE_TRANSCRIPT,
    phase: 'success' as const,
    rows,
    markerExport: { phase, message: '', added: 0, skipped: 0 },
  });

  it.each([
    ['Start comparison', WIRE_TRANSCRIPT],
    ['Chapter 2', { ...WIRE_TRANSCRIPT, phase: 'need_chapter' as const, chapters: ['Chapter 1', 'Chapter 2'] }],
  ])('%s asks the host once however often it is pressed, and says it was heard', async (name, state) => {
    const transcriptStart = vi.fn(() => new Promise<never>(() => {}));
    render(
      <ApiProvider api={createMockApi({ transcriptStart })}>
        <CompareRun {...props} state={state} />
      </ApiProvider>,
    );
    const button = screen.getByRole('button', { name });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    fireEvent.click(button);
    expect(transcriptStart).toHaveBeenCalledOnce();
  });

  it('Export asks once, and keeps the keyboard while it runs and when nothing is left to export', async () => {
    let answer = () => {};
    const transcriptExportMarkers = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const api = createMockApi({ transcriptExportMarkers });
    const view = (state: ReturnType<typeof exported>) => (
      <ApiProvider api={api}>
        <CompareRun {...props} state={state} />
      </ApiProvider>
    );
    const { rerender } = render(view(exported('idle')));
    const button = screen.getByRole('button', { name: /^Export/ });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(transcriptExportMarkers).toHaveBeenCalledOnce();

    rerender(view(exported('exporting')));
    await act(async () => answer());
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(transcriptExportMarkers).toHaveBeenCalledOnce();
    expect((button as HTMLButtonElement).disabled).toBe(false);

    rerender(view(exported('complete', [])));
    expect(screen.getByRole('button', { name: /^Export/ })).toBe(button);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-description')).toBe('No new markers are ready to export');
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(transcriptExportMarkers).toHaveBeenCalledOnce();
  });
});

describe('CompareRun DAW-link gating', () => {
  it('gates Start comparison without a linked DAW file, and lets it run once linked', async () => {
    const transcriptStart = vi.fn().mockResolvedValue({ status: 'started' });
    const props = {
      chapterTitle: 'Chapter 1',
      state: WIRE_TRANSCRIPT,
      notify: vi.fn(),
      reviewingLast: false,
      onReviewLast: vi.fn(),
      onCloseLast: vi.fn(),
      foundHere: 0,
    };
    const { rerender } = render(
      <ApiProvider api={createMockApi({ transcriptStart })}>
        <CompareRun {...props} dawFileLinked={false} />
      </ApiProvider>,
    );
    const gated = screen.getByRole('button', { name: /Start comparison/ });
    expect(gated.getAttribute('aria-disabled')).toBe('true');
    // The reason is the button's description and, in sight, beside it (alignment audit XPC-15).
    expect(screen.getAllByText('Link a REAPER project (.rpp) file to start a comparison.')).toHaveLength(2);
    fireEvent.click(gated);
    expect(transcriptStart).not.toHaveBeenCalled();

    rerender(
      <ApiProvider api={createMockApi({ transcriptStart })}>
        <CompareRun {...props} dawFileLinked />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Start comparison/ }));
    // The chapter view names its own chapter, so the host never guesses it from the track name.
    await waitFor(() => expect(transcriptStart).toHaveBeenCalledWith(expect.objectContaining({ chapterTitle: 'Chapter 1' })));
  });

  // The DAW port's review capability, moved from the retired Proofing nav item: once a file is linked,
  // whether a comparison can start comes from the `review` capability, so a REAPER that is not connected says so.
  it('gates Start comparison on the review capability when REAPER is not connected', async () => {
    render(
      <ApiProvider api={createMockApi({}, { daw: { connected: false } })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /Start comparison/ }).getAttribute('aria-disabled')).toBe('true'));
    // The reason is the button's description and, in sight, beside it (alignment audit XPC-15).
    expect(screen.getAllByText(/REAPER is not connected to this app/)).toHaveLength(2);
  });

  it('disables marker export without a linked DAW file, and for the last comparison under review', () => {
    const results = {
      ...WIRE_TRANSCRIPT,
      phase: 'success' as const,
      rows: WIRE_DISCREPANCIES,
      markerExport: { phase: 'idle' as const, message: '', added: 0, skipped: 0 },
    };
    const { rerender } = render(
      <ApiProvider api={createMockApi()}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={results}
          notify={vi.fn()}
          dawFileLinked={false}
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={2}
        />
      </ApiProvider>,
    );
    expect(screen.getByRole('button', { name: /Export/ }).getAttribute('aria-disabled')).toBe('true');
    rerender(
      <ApiProvider api={createMockApi()}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          lastCompleted={results}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={2}
        />
      </ApiProvider>,
    );
    expect(screen.getByRole('button', { name: /Export/ }).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('CompareRun chapter choice', () => {
  it('asks which chapter the track belongs to in a named region inside the run', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'need_chapter', chapters: ['Chapter 1', 'Chapter 2'] }}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    expect(screen.getByRole('region', { name: 'Compare the recording with the script' })).toBeTruthy();
    const region = screen.getByRole('region', { name: 'Choose manuscript chapter' });
    expect(within(region).getByRole('heading', { level: 2 })).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Chapter 2' })).toBeTruthy();
  });
});

describe('CompareRun vocabulary suggestions', () => {
  it('does not show candidates until requested, then accepts manifest candidates once', async () => {
    const api = createMockApi();
    render(
      <ApiProvider api={api}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    await screen.findByText('Vocabulary hints');
    expect(screen.queryByRole('button', { name: /\+ Alice/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Suggest from manuscript/ }));
    const alice = await screen.findByRole('button', { name: /\+ Alice/ });
    fireEvent.click(alice);
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Suggest from manuscript/ }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /\+ Alice/ })).toBeNull());
  });

  it('says how many discrepancies this chapter has and exports only pending markers on explicit request', async () => {
    const exportMarkers = vi.fn().mockResolvedValue(undefined);
    const api = createMockApi({ transcriptExportMarkers: exportMarkers });
    render(
      <ApiProvider api={api}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'success', rows: WIRE_DISCREPANCIES, markerExport: { phase: 'idle', message: '', added: 0, skipped: 0 } }}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={2}
        />
      </ApiProvider>,
    );

    expect(screen.getByText(/2 discrepancies in Chapter 1 \(1 more in other chapters\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export 1 marker' }));
    await waitFor(() => expect(exportMarkers).toHaveBeenCalledOnce());
  });

  it('New comparison resets a live run, and only closes the last comparison under review', async () => {
    const transcriptReset = vi.fn().mockResolvedValue(undefined);
    const onCloseLast = vi.fn();
    const results = { ...WIRE_TRANSCRIPT, phase: 'success' as const, rows: WIRE_DISCREPANCIES };
    const { rerender } = render(
      <ApiProvider api={createMockApi({ transcriptReset })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={results}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={onCloseLast}
          foundHere={2}
        />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'New comparison' }));
    await waitFor(() => expect(transcriptReset).toHaveBeenCalledOnce());

    rerender(
      <ApiProvider api={createMockApi({ transcriptReset })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          lastCompleted={results}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast
          onReviewLast={vi.fn()}
          onCloseLast={onCloseLast}
          foundHere={2}
        />
      </ApiProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'New comparison' }));
    expect(onCloseLast).toHaveBeenCalledOnce();
    expect(transcriptReset).toHaveBeenCalledOnce();
  });

  it('gates on the approved Whisper model, installs it, then starts the comparison', async () => {
    const transcriptStart = vi
      .fn()
      .mockResolvedValueOnce({
        status: 'asset_required',
        model: {
          id: 'small',
          provider: 'faster-whisper',
          displayName: 'Small',
          version: '1',
          publisher: 'Systran',
          license: 'MIT',
          licenseUrl: 'https://example.invalid',
          modelCardUrl: '',
          provenanceUrl: '',
          attribution: '',
        },
        installState: 'not_installed',
        downloadSize: 483546902,
      })
      .mockResolvedValueOnce({ status: 'started' });
    const whisperInstall = vi.fn().mockResolvedValue({
      id: 'w-1',
      modelId: 'small',
      phase: 'success',
      message: 'Whisper model installed and verified.',
      percent: 100,
      bytesDone: 10,
      bytesTotal: 10,
      error: '',
    });
    const api = createMockApi({ transcriptStart, whisperInstall });
    render(
      <ApiProvider api={api}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Start comparison/ }));
    await screen.findByText('Download the transcription model?');
    fireEvent.click(screen.getByRole('button', { name: 'Download model' }));

    await waitFor(() => expect(whisperInstall).toHaveBeenCalledWith('small'));
    await waitFor(() => expect(transcriptStart).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Download the transcription model?')).toBeNull());
  });
});

describe('CompareRun "may have changed since comparison"', () => {
  const resultsProps = (overrides: Partial<Parameters<typeof CompareRun>[0]> = {}) => ({
    chapterTitle: 'Chapter 1',
    state: { ...WIRE_TRANSCRIPT, phase: 'success' as const, rows: WIRE_DISCREPANCIES, projectChangeCount: 41 },
    notify: vi.fn(),
    dawFileLinked: true,
    reviewingLast: false,
    onReviewLast: vi.fn(),
    onCloseLast: vi.fn(),
    foundHere: 2,
    ...overrides,
  });

  it('shows the label once a background check finds REAPER’s count has moved past the comparison’s baseline', async () => {
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun {...resultsProps()} />
      </ApiProvider>,
    );
    await waitFor(() => expect(screen.getByText('The REAPER project may have changed since this comparison.')).toBeTruthy());
  });

  it('says nothing when the checked count still matches the comparison’s baseline', async () => {
    render(
      <ApiProvider api={createMockApi({}, { projectState: 'unchanged' })}>
        <CompareRun {...resultsProps()} />
      </ApiProvider>,
    );
    await screen.findByText(/2 discrepancies/);
    expect(screen.queryByText(/may have changed/)).toBeNull();
  });

  it('says nothing when the mock DAW reports the count the comparison started from (one counter for the comparison, the check and the DAW)', async () => {
    render(
      <ApiProvider api={createMockApi({}, { projectState: 'unchanged' })}>
        <CompareRun {...resultsProps()} />
      </ApiProvider>,
    );
    await screen.findByText(/2 discrepancies/);
    act(() => (window.__NARRATION_MOCK_DAW__ as { reportProjectCount(): void }).reportProjectCount());
    await act(async () => {});
    expect(screen.queryByText(/may have changed/)).toBeNull();
  });

  it('never checks, and never shows the label, when the comparison carries no baseline count', async () => {
    const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
    render(
      <ApiProvider api={createMockApi({ projectStateCheck })}>
        <CompareRun {...resultsProps({ state: { ...WIRE_TRANSCRIPT, phase: 'success', rows: WIRE_DISCREPANCIES, projectChangeCount: undefined } })} />
      </ApiProvider>,
    );
    await screen.findByText(/2 discrepancies/);
    expect(projectStateCheck).not.toHaveBeenCalled();
    expect(screen.queryByText(/may have changed/)).toBeNull();
  });

  it('says nothing outside the results view, even with a baseline on the run', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun {...resultsProps({ state: { ...WIRE_TRANSCRIPT, phase: 'idle', projectChangeCount: 41 } })} />
      </ApiProvider>,
    );
    expect(screen.queryByText(/may have changed/)).toBeNull();
  });

  it('checks the last completed comparison’s baseline while reviewing it, not the idle live state', async () => {
    const results = { ...WIRE_TRANSCRIPT, phase: 'success' as const, rows: WIRE_DISCREPANCIES, projectChangeCount: 41 };
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun {...resultsProps({ state: WIRE_TRANSCRIPT, lastCompleted: results, reviewingLast: true })} />
      </ApiProvider>,
    );
    await waitFor(() => expect(screen.getByText('The REAPER project may have changed since this comparison.')).toBeTruthy());
  });

  describe('hears the edits instead of asking every 30 s', () => {
    const quietApi = () => {
      let emit: (edit: { changeCount: number; projectChanged?: boolean }) => void = () => {};
      const off = vi.fn();
      const subscribeDawProjectEdited = vi.fn((listener: typeof emit) => ((emit = listener), off));
      const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
      const projectStateChangedSince = vi.fn(async (current: number, baseline: number) => ({ changed: current !== baseline }));
      return {
        api: createMockApi({ subscribeDawProjectEdited, projectStateCheck, projectStateChangedSince } as never),
        emit: (edit: { changeCount: number; projectChanged?: boolean }) => emit(edit),
        off,
        projectStateCheck,
        projectStateChangedSince,
      };
    };

    it('an edit the host announces shows the label at once, with no read of REAPER', async () => {
      const { api, emit, projectStateCheck, projectStateChangedSince } = quietApi();
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      const reads = projectStateCheck.mock.calls.length;
      expect(screen.queryByText(/may have changed/)).toBeNull();
      act(() => emit({ changeCount: 44 }));
      await waitFor(() => expect(screen.getByText('The REAPER project may have changed since this comparison.')).toBeTruthy());
      expect(projectStateChangedSince).toHaveBeenCalledWith(44, 41);
      expect(projectStateCheck.mock.calls.length).toBe(reads);
    });

    it('an announcement of the comparison’s own count says nothing, and a later edit shows the label', async () => {
      const { api, emit } = quietApi();
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      act(() => emit({ changeCount: 41 }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByText(/may have changed/)).toBeNull();
      act(() => emit({ changeCount: 42 }));
      await waitFor(() => expect(screen.getByText(/may have changed/)).toBeTruthy());
    });

    it('another project at the comparison’s own count shows the label (#3583)', async () => {
      const { api, emit } = quietApi();
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      act(() => emit({ changeCount: 41, projectChanged: true }));
      await waitFor(() => expect(screen.getByText(/may have changed/)).toBeTruthy());
      // A later check that reads the baseline count does not clear it: that count is another project's.
      await act(async () => emit({ changeCount: 41, projectChanged: false }));
      expect(screen.getByText(/may have changed/)).toBeTruthy();
    });

    it('listens only while results are shown: when they close, an edit is not compared and no note shows', async () => {
      let listener: (edit: { changeCount: number }) => void = () => {};
      const off = vi.fn(() => {
        listener = () => {};
      });
      const subscribeDawProjectEdited = vi.fn((next: typeof listener) => ((listener = next), off));
      const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
      const projectStateChangedSince = vi.fn(async (current: number, baseline: number) => ({ changed: current !== baseline }));
      const api = createMockApi({ subscribeDawProjectEdited, projectStateCheck, projectStateChangedSince } as never);
      const view = render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      const heard = listener;
      view.rerender(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps({ state: { ...WIRE_TRANSCRIPT, phase: 'idle', projectChangeCount: 41 } })} />
        </ApiProvider>,
      );
      expect(off).toHaveBeenCalled();
      const compared = projectStateChangedSince.mock.calls.length;
      // The listener that was heard before the results closed is ignored, and so is any later one.
      act(() => heard({ changeCount: 50 }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(projectStateChangedSince.mock.calls.length).toBe(compared);
      expect(screen.queryByText(/may have changed/)).toBeNull();
    });

    // The mock host answers each check with its own state (what the real one does when REAPER answers); the spy counts the asks.
    const asked = () => {
      const api = createMockApi();
      return { api, projectStateCheck: vi.spyOn(api, 'projectStateCheck') };
    };
    const results = () => <CompareRun {...resultsProps()} />;
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

    it('a check that fails is asked again soon, not left to the backstop, because the edits made earlier are not announced again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { api, projectStateCheck } = asked();
        projectStateCheck.mockRejectedValueOnce(new Error('REAPER is not answering'));
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(5_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
        // The retry was answered: nothing more is asked before the backstop.
        await advance(60_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a check that keeps failing is asked again at 5 s and 30 s, then only on the backstop', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { api, projectStateCheck } = asked();
        projectStateCheck.mockRejectedValue(new Error('REAPER is not answering'));
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(5_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
        await advance(30_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(3);
        await advance(200_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(3);
        await advance(70_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    // A host whose project-state surface is driven by the test: `replay` is the state it hands a new subscriber, `check` what an ask does.
    const hostWith = (replay: unknown | undefined, check: (publish: (state: unknown) => void) => Promise<{ status: 'started' }>) => {
      const listeners = new Set<(state: unknown) => void>();
      const publish = (state: unknown) => listeners.forEach((listener) => listener(state));
      const projectStateCheck = vi.fn(() => check(publish));
      const subscribeProjectState = vi.fn((listener: (state: unknown) => void) => {
        listeners.add(listener);
        if (replay !== undefined) listener(replay);
        return () => listeners.delete(listener);
      });
      return { api: { ...createMockApi(), projectStateCheck, subscribeProjectState } as never, projectStateCheck };
    };
    const state = (phase: string, changeCount: number | null = null) => ({
      runId: 'r',
      phase,
      message: '',
      changeCount,
      projectFile: '',
      savedModifiedAt: null,
    });

    it('a failure the host reports twice (an error state and a rejected call) is one failure: the retries are 5 s and 30 s, not both used at once', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { api, projectStateCheck } = hostWith(undefined, async (publish) => {
          publish(state('error'));
          throw new Error('the REAPER bridge is unavailable');
        });
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(5_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
        await advance(30_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('an old error the state replays on subscribe does not use up a retry, and an old count it replays is not shown', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        // The state from an earlier opening says error; a count of 99 would be "changed" against 41.
        const { api, projectStateCheck } = hostWith(state('error'), async () => {
          throw new Error('the REAPER bridge is unavailable');
        });
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(5_100);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('an old count the state replays on subscribe is not this opening’s answer: no note until its own check answers', async () => {
      const { api } = hostWith(state('success', 99), async () => ({ status: 'started' as const }));
      render(<ApiProvider api={api}>{results()}</ApiProvider>);
      await screen.findByText(/2 discrepancies/);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(screen.queryByText(/may have changed/)).toBeNull();
    });

    it('a late answer ends the wait: the retry it queued is cancelled, and a slow REAPER is not asked again and again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        // The answer comes 21 s after the ask: after the 20 s mark queued a retry, before it fires.
        const { api, projectStateCheck } = hostWith(undefined, async (publish) => {
          setTimeout(() => publish(state('success', 41)), 21_000);
          return { status: 'started' as const };
        });
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        await advance(21_500);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(120_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('the newest comparison asked is the one that counts, whichever finishes first', async () => {
      const deferred: Array<(result: { changed: boolean }) => void> = [];
      let emit: (edit: { changeCount: number }) => void = () => {};
      const subscribeDawProjectEdited = vi.fn((listener: typeof emit) => ((emit = listener), () => {}));
      const projectStateChangedSince = vi.fn(() => new Promise<{ changed: boolean }>((resolve) => deferred.push(resolve)));
      const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
      const api = createMockApi({ subscribeDawProjectEdited, projectStateChangedSince, projectStateCheck } as never);
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      act(() => emit({ changeCount: 41 }));
      act(() => emit({ changeCount: 44 }));
      expect(deferred.length).toBe(2);
      // The newer comparison (44, changed) is answered first, then the older (41, unchanged): the older does not undo it.
      await act(async () => deferred[1]!({ changed: true }));
      await act(async () => deferred[0]!({ changed: false }));
      expect(screen.queryByText(/may have changed/)).not.toBeNull();
    });

    it('an older count heard after a newer one does not clear the note', async () => {
      let emit: (edit: { changeCount: number }) => void = () => {};
      const subscribeDawProjectEdited = vi.fn((listener: typeof emit) => ((emit = listener), () => {}));
      const projectStateChangedSince = vi.fn(async (current: number, baseline: number) => ({ changed: current !== baseline }));
      const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
      const api = createMockApi({ subscribeDawProjectEdited, projectStateChangedSince, projectStateCheck } as never);
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      // An edit made the count 42: the note shows. A count of 41 heard after it was read before that edit, so it is stale.
      act(() => emit({ changeCount: 42 }));
      expect(await screen.findByText(/may have changed/)).toBeTruthy();
      act(() => emit({ changeCount: 41 }));
      await act(async () => {});
      expect(screen.queryByText(/may have changed/)).not.toBeNull();
      expect(projectStateChangedSince).not.toHaveBeenCalledWith(41, 41);
    });

    it('a count below the baseline after the note was hidden shows it: the project was reopened and its counter reset', async () => {
      let emit: (edit: { changeCount: number }) => void = () => {};
      const subscribeDawProjectEdited = vi.fn((listener: typeof emit) => ((emit = listener), () => {}));
      const projectStateChangedSince = vi.fn(async (current: number, baseline: number) => ({ changed: current !== baseline }));
      const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
      const api = createMockApi({ subscribeDawProjectEdited, projectStateChangedSince, projectStateCheck } as never);
      render(
        <ApiProvider api={api}>
          <CompareRun {...resultsProps()} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      act(() => emit({ changeCount: 41 }));
      await act(async () => {});
      expect(screen.queryByText(/may have changed/)).toBeNull();
      act(() => emit({ changeCount: 3 }));
      expect(await screen.findByText(/may have changed/)).toBeTruthy();
    });

    it('a check REAPER never answers is treated as failed after 20 s and asked again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        // The ask is accepted and nothing is ever published.
        const projectStateCheck = vi.fn().mockResolvedValue({ status: 'started' as const });
        const api = createMockApi({ projectStateCheck } as never);
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(19_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(7_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('the note of an earlier baseline is cleared when the results switch to another comparison, until its count is known', async () => {
      const results = (count: number) => ({ ...WIRE_TRANSCRIPT, phase: 'success' as const, rows: WIRE_DISCREPANCIES, projectChangeCount: count });
      const view = render(
        <ApiProvider api={createMockApi()}>
          <CompareRun {...resultsProps({ state: results(41) })} />
        </ApiProvider>,
      );
      await waitFor(() => expect(screen.getByText(/may have changed/)).toBeTruthy());
      const quiet = createMockApi({ projectStateCheck: vi.fn().mockRejectedValue(new Error('x')) } as never);
      view.rerender(
        <ApiProvider api={quiet}>
          <CompareRun {...resultsProps({ state: results(7) })} />
        </ApiProvider>,
      );
      await screen.findByText(/2 discrepancies/);
      expect(screen.queryByText(/may have changed/)).toBeNull();
    });

    it('asks REAPER once when the results open, then only on a slow backstop, not every 30 s', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { api, projectStateCheck } = asked();
        render(<ApiProvider api={api}>{results()}</ApiProvider>);
        await screen.findByText(/2 discrepancies/);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(120_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(1);
        await advance(181_000);
        expect(projectStateCheck).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('a failed check is quiet: no label, no crash', async () => {
    render(
      <ApiProvider api={createMockApi({}, { projectState: 'error' })}>
        <CompareRun {...resultsProps()} />
      </ApiProvider>,
    );
    await screen.findByText(/2 discrepancies/);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText(/may have changed/)).toBeNull();
  });
});

describe('CompareRun vocabulary hints feedback', () => {
  function renderHints(overrides: Parameters<typeof createMockApi>[0] = {}) {
    const notify = vi.fn();
    const api = createMockApi(overrides);
    render(
      <ApiProvider api={api}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={WIRE_TRANSCRIPT}
          notify={notify}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    return notify;
  }
  const suggest = () => fireEvent.click(screen.getByRole('button', { name: /Suggest from manuscript/ }));

  it('says nothing was found when the Story Bible offers no names', async () => {
    const notify = renderHints({ transcriptSuggestHints: async () => ({ terms: [], found: 0 }) });
    await screen.findByText('Vocabulary hints');

    suggest();

    await waitFor(() => expect(notify).toHaveBeenCalledWith('No names found in the Story Bible yet. Build it or add entries, then try again.'));
  });

  it('says everything found is already accepted, and how many that is', async () => {
    const notify = renderHints({ transcriptSuggestHints: async () => ({ terms: [], found: 3 }) });
    await screen.findByText('Vocabulary hints');

    suggest();

    await waitFor(() => expect(notify).toHaveBeenCalledWith('No new suggestions: all 3 names found are already accepted.'));
  });

  it('counts the new suggestions, and says so when a second click finds only ones already shown', async () => {
    const notify = renderHints({ transcriptSuggestHints: async () => ({ terms: ['Alice', 'Zeph'], found: 2 }) });
    await screen.findByText('Vocabulary hints');

    suggest();
    await waitFor(() => expect(notify).toHaveBeenLastCalledWith('Found 2 new suggestions.'));
    suggest();

    await waitFor(() => expect(notify).toHaveBeenLastCalledWith('The 2 suggestions found are already shown. Click one to accept it.'));
    expect(screen.getAllByRole('button', { name: /^\+ / })).toHaveLength(2);
  });

  it('matches suggestions against accepted hints regardless of case', async () => {
    const notify = renderHints({ transcriptHints: async () => ['alice'], transcriptSuggestHints: async () => ({ terms: ['Alice', 'Zeph'], found: 2 }) });
    await screen.findByText('alice');

    suggest();

    await waitFor(() => expect(notify).toHaveBeenLastCalledWith('Found 1 new suggestion.'));
    expect(screen.queryByRole('button', { name: '+ Alice' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ Zeph' })).toBeTruthy();
  });

  it('reports the host reason when Suggest fails', async () => {
    const notify = renderHints({ transcriptSuggestHints: () => Promise.reject('build the Story Bible before requesting vocabulary suggestions') });
    await screen.findByText('Vocabulary hints');

    suggest();

    await waitFor(() => expect(notify).toHaveBeenCalledWith('build the Story Bible before requesting vocabulary suggestions', 'error'));
  });

  describe('hints that could not be read (#3850)', () => {
    const BAD = 'the saved vocabulary hints file is not a valid list';
    const TOLD = `The saved vocabulary hints could not be read. The app keeps trying. Reason: ${BAD}`;
    afterEach(() => void vi.useRealTimers());
    const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add a vocabulary term' });
    const again = () => screen.queryByRole('button', { name: 'Read the saved hints again' });
    const off = (control: HTMLElement) => control.getAttribute('aria-disabled') === 'true' && control.getAttribute('aria-description');
    const suggestButton = () => screen.getByRole('button', { name: 'Suggest from manuscript' });
    /** A read the test answers, one answer per call. */
    const heldReads = () => {
      const out: { resolve: (hints: string[]) => void; reject: (why: string) => void }[] = [];
      return { out, read: vi.fn(() => new Promise<string[]>((resolve, reject) => out.push({ resolve, reject }))) };
    };

    it('says so once, never "No hints yet", and keeps a Retry once the message has gone, busy while it reads, with the keyboard, until it works', async () => {
      const { out, read } = heldReads();
      const toast = vi.spyOn(overlay, 'toast');
      fakeClock();
      renderHints({ transcriptHints: read });
      expect(screen.getByText('Reading the saved hints…')).toBeTruthy();
      await act(async () => out[0]!.reject(BAD));
      expect(toast).not.toHaveBeenCalled();
      // The app reads again by itself, and says it only when that has failed twice, with no button (#5046).
      for (const wait of [2000, 10_000]) {
        await act(async () => void (await vi.advanceTimersByTimeAsync(wait)));
        await act(async () => out.at(-1)!.reject(BAD));
      }
      const message = await findToast(TOLD);
      expect(message.action).toBeUndefined();
      expect(toast).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/No hints yet/)).toBeNull();
      expect(screen.getByText(/The saved hints could not be read/)).toBeTruthy();
      act(() => overlay.dismissToast(message.id));
      again()!.focus();
      fireEvent.click(again()!);
      expect(again()!.getAttribute('aria-busy')).toBe('true');
      // A press while it is out joins it.
      fireEvent.click(again()!);
      expect(read).toHaveBeenCalledTimes(4);
      await act(async () => out[3]!.reject(BAD));
      expect(document.activeElement).toBe(again());
      fireEvent.click(again()!);
      await act(async () => out[4]!.resolve(['Alice']));
      expect(screen.getByText('Alice')).toBeTruthy();
      expect(again()).toBeNull();
      expect(overlay.getSnapshot().toasts.some((one) => one.text === TOLD)).toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(box()));
    });

    it.each(['still out', 'failed'])('while the read is %s nothing can be added, with the reason, so no list is saved over the one not read', async (kind) => {
      const { out, read } = heldReads();
      const save = vi.fn().mockResolvedValue(undefined);
      const suggestions = vi.fn(async () => ({ terms: ['Zeph'], found: 1 }));
      renderHints({ transcriptHints: read, transcriptSaveHints: save, transcriptSuggestHints: suggestions });
      if (kind === 'failed') await act(async () => out[0]!.reject(BAD));
      const reason = kind === 'failed' ? /could not be read, so none can be added/ : /^Reading the saved hints/;
      expect(screen.getByText(reason)).toBeTruthy();
      expect(off(box())).toMatch(reason);
      expect(off(suggestButton())).toMatch(reason);
      await userEvent.type(box(), 'Zeph{Enter}');
      await userEvent.click(suggestButton());
      await userEvent.tab();
      expect(box().value).toBe('');
      expect([save.mock.calls.length, suggestions.mock.calls.length]).toEqual([0, 0]);
    });

    describe('Start a new hints list', () => {
      const start = () => screen.queryByRole('button', { name: 'Start a new hints list' });
      const question = () => screen.queryByRole('alertdialog', { name: 'Start a new hints list?' });
      const agree = () => userEvent.click(within(question()!).getByRole('button', { name: 'Start new list' }));
      /** A deferred save: the test says how the host answers. */
      const heldSave = () => {
        const out: { resolve: () => void; reject: (error: Error) => void }[] = [];
        return { out, save: vi.fn((_: string[]) => new Promise<void>((resolve, reject) => out.push({ resolve, reject }))) };
      };
      const draw = (overrides: Parameters<typeof createMockApi>[0]) => {
        const notify = vi.fn();
        const view = render(
          <ApiProvider api={createMockApi(overrides)}>
            <CompareRun
              chapterTitle="Chapter 1"
              state={WIRE_TRANSCRIPT}
              notify={notify}
              dawFileLinked
              reviewingLast={false}
              onReviewLast={vi.fn()}
              onCloseLast={vi.fn()}
              foundHere={0}
            />
          </ApiProvider>,
        );
        return { ...view, notify };
      };
      const open = async () => {
        await waitFor(() => expect(start()).toBeTruthy());
        await userEvent.click(start()!);
        await waitFor(() => expect(question()).toBeTruthy());
      };

      it('is there only while the hints are unread, asks with Cancel focused, and Cancel saves nothing', async () => {
        const { out, read } = heldReads();
        const save = vi.fn().mockResolvedValue(undefined);
        draw({ transcriptHints: read, transcriptSaveHints: save });
        expect(start()).toBeNull();
        await act(async () => out[0]!.reject(BAD));
        await open();
        const asked = within(question()!);
        expect(asked.getByText('The saved hints could not be read. The old file is kept beside the new one.')).toBeTruthy();
        const cancel = asked.getByRole('button', { name: 'Cancel' });
        await waitFor(() => expect(document.activeElement).toBe(cancel));
        await userEvent.click(cancel);
        await waitFor(() => expect(question()).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(start()));
        expect(save).not.toHaveBeenCalled();
        await userEvent.click(again()!);
        await act(async () => out[1]!.resolve(['Alice']));
        expect(start()).toBeNull();
      });

      it('saves an empty list: the box is on and empty with the keyboard in it, and Retry and its message go', async () => {
        fakeClock();
        const save = vi.fn().mockResolvedValue(undefined);
        const { notify } = draw({ transcriptHints: () => Promise.reject(BAD), transcriptSaveHints: save });
        await failTwiceMore();
        await findToast(TOLD);
        await open();
        await agree();
        await waitFor(() => expect(question()).toBeNull());
        expect(save.mock.calls).toEqual([[[]]]);
        expect([start(), again()]).toEqual([null, null]);
        expect(screen.getByText(/No hints yet/)).toBeTruthy();
        expect(overlay.getSnapshot().toasts.some((one) => one.text === TOLD)).toBe(false);
        await waitFor(() => expect(document.activeElement).toBe(box()));
        await userEvent.keyboard('Zeph{Enter}');
        expect(save).toHaveBeenLastCalledWith(['Zeph']);
        expect(notify).not.toHaveBeenCalled();
      });

      it('a refused save says why in place of the read’s message, changes nothing, and goes with a save that works', async () => {
        fakeClock();
        const REFUSED = 'The new hints list was not saved: the old hints file could not be set aside: access is denied';
        const refusal = new Error('the old hints file could not be set aside: access is denied');
        const save = vi.fn().mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
        draw({ transcriptHints: () => Promise.reject(BAD), transcriptSaveHints: save });
        await failTwiceMore();
        await findToast(TOLD);
        await open();
        await agree();
        await findToast(REFUSED);
        expect(toastTexts()).toEqual([REFUSED]);
        await waitFor(() => expect(question()).toBeNull());
        expect(off(box())).toMatch(/could not be read/);
        expect(again()).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(start()));
        // Closed and refused again in the same words: said again.
        act(() => clearToasts());
        await open();
        await agree();
        await findToast(REFUSED);
        await waitFor(() => expect(question()).toBeNull());
        await open();
        await agree();
        await waitFor(() => expect(off(box())).toBe(false));
        expect(toastTexts()).toEqual([]);
      });

      it('a Retry after a refusal reads, and its own failure is what is said then', async () => {
        fakeClock();
        const read = vi.fn().mockRejectedValue(BAD);
        draw({ transcriptHints: read, transcriptSaveHints: vi.fn().mockRejectedValue(new Error('disk full')) });
        await open();
        await agree();
        await findToast('was not saved: disk full');
        await waitFor(() => expect(question()).toBeNull());
        const reads = read.mock.calls.length;
        await userEvent.click(again()!);
        expect(read).toHaveBeenCalledTimes(reads + 1);
        // The read's own failure takes the refusal's place, said once the app's two reads after it have failed too.
        await failTwiceMore();
        await findToast(TOLD);
        expect(toastTexts()).toEqual([TOLD]);
      });

      it('asked again while a save is still out, it says so and cannot be agreed to; the late answer leaves that question up', async () => {
        const { out, save } = heldSave();
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          draw({ transcriptHints: () => Promise.reject(BAD), transcriptSaveHints: save });
          await open();
          fireEvent.click(within(question()!).getByRole('button', { name: 'Start new list' }));
          await waitFor(() => expect(out).toHaveLength(1));
          await act(async () => void (await vi.advanceTimersByTimeAsync(OVERDUE_MS + 100)));
          const leave = within(question()!)
            .getAllByRole('button', { name: 'Close' })
            .find((one) => one.hasAttribute('data-stay-button'))!;
          fireEvent.click(leave);
          await waitFor(() => expect(question()).toBeNull());
          await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
          fireEvent.click(start()!);
          await waitFor(() => expect(question()).toBeTruthy());
          const press = within(question()!).getByRole('button', { name: 'Start new list' });
          expect(off(press)).toBe('The new hints list is still being saved.');
          expect(press.getAttribute('aria-busy')).toBeNull();
          fireEvent.click(press);
          expect(save).toHaveBeenCalledTimes(1);
          await act(async () => out[0]!.reject(new Error('disk full')));
          await findToast('was not saved: disk full');
          expect(question()).toBeTruthy();
          expect(off(within(question()!).getByRole('button', { name: 'Start new list' }))).toBe(false);
        } finally {
          vi.useRealTimers();
        }
      });

      it('never replaces a list that can be read by then: it is shown instead', async () => {
        const read = vi.fn().mockRejectedValueOnce(BAD).mockResolvedValue(['Alice']);
        const save = vi.fn().mockResolvedValue(undefined);
        const { notify } = draw({ transcriptHints: read, transcriptSaveHints: save });
        await open();
        await agree();
        await screen.findByText('Alice');
        expect(save).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledWith('The saved hints could be read after all, so they were kept.');
      });

      it('a list a Retry has read before the save is not replaced, nor what was added since', async () => {
        const { out, read } = heldReads();
        const save = vi.fn().mockResolvedValue(undefined);
        draw({ transcriptHints: read, transcriptSaveHints: save });
        await act(async () => out[0]!.reject(BAD));
        await open();
        await agree();
        await waitFor(() => expect(out).toHaveLength(2));
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Read the saved hints again', hidden: true })));
        await act(async () => out[2]!.resolve(['Alice']));
        await screen.findByText('Alice');
        await userEvent.type(box(), 'Zeph{Enter}');
        await act(async () => out[1]!.reject(BAD));
        expect(save.mock.calls).toEqual([[['Alice', 'Zeph']]]);
        expect(screen.getByText('Zeph')).toBeTruthy();
      });

      it('is off, with the reason, while a Retry reads', async () => {
        const { out, read } = heldReads();
        draw({ transcriptHints: read });
        await act(async () => out[0]!.reject(BAD));
        await waitFor(() => expect(off(start()!)).toBe(false));
        await userEvent.click(again()!);
        expect(off(start()!)).toBe('Reading the saved hints…');
        await userEvent.click(start()!);
        expect(question()).toBeNull();
        await act(async () => out[1]!.reject(BAD));
        expect(off(start()!)).toBe(false);
      });

      it('an earlier Retry that reads the old list during the save keeps it, and what was added to it', async () => {
        const { out, read } = heldReads();
        const saves = heldSave();
        draw({ transcriptHints: read, transcriptSaveHints: saves.save });
        await act(async () => out[0]!.reject(BAD));
        await open();
        await agree();
        await waitFor(() => expect(out).toHaveLength(2));
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Read the saved hints again', hidden: true })));
        await waitFor(() => expect(out).toHaveLength(3));
        // The list still cannot be read for the new one, so the empty list is on its way when the Retry answers.
        await act(async () => out[1]!.reject(BAD));
        expect(saves.save.mock.calls).toEqual([[[]]]);
        await act(async () => out[2]!.resolve(['Alice']));
        await waitFor(() => expect(question()).toBeNull());
        await userEvent.type(box(), 'Zeph{Enter}');
        await act(async () => saves.out[0]!.resolve());
        expect(screen.getByText('Alice')).toBeTruthy();
        expect(screen.getByText('Zeph')).toBeTruthy();
        // Saved again after the empty list, which may have been written over it.
        expect(saves.save.mock.calls.slice(1)).toEqual([[['Alice', 'Zeph']], [['Alice', 'Zeph']]]);
        await userEvent.type(box(), 'Juno{Enter}');
        expect(saves.save).toHaveBeenLastCalledWith(['Alice', 'Zeph', 'Juno']);
      });

      it('a Retry pressed while the new list is saved waits for it', async () => {
        const { out, save } = heldSave();
        const read = vi.fn().mockRejectedValue(BAD);
        draw({ transcriptHints: read, transcriptSaveHints: save });
        await open();
        await agree();
        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        const reads = read.mock.calls.length;
        await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Read the saved hints again', hidden: true })));
        expect(read).toHaveBeenCalledTimes(reads);
        await act(async () => out[0]!.resolve());
        await waitFor(() => expect(off(box())).toBe(false));
        await waitFor(() => expect(read).toHaveBeenCalledTimes(reads + 1));
        expect([start(), again()]).toEqual([null, null]);
      });

      // The page goes with a switch of project (App's boundary key), and the panel with its button or its chapter.
      it('a panel that goes with the question open takes it along and writes nothing', async () => {
        const save = vi.fn().mockResolvedValue(undefined);
        const { unmount } = draw({ transcriptHints: () => Promise.reject(BAD), transcriptSaveHints: save });
        await open();
        unmount();
        expect(question()).toBeNull();
        expect(save).not.toHaveBeenCalled();
      });

      it('a panel that goes after the answer and before the save writes nothing', async () => {
        const { out, read } = heldReads();
        const save = vi.fn().mockResolvedValue(undefined);
        const { unmount } = draw({ transcriptHints: read, transcriptSaveHints: save });
        await act(async () => out[0]!.reject(BAD));
        await open();
        await agree();
        await waitFor(() => expect(out).toHaveLength(2));
        unmount();
        await act(async () => out[1]!.reject(BAD));
        expect(save).not.toHaveBeenCalled();
      });

      it.each(['resolve', 'reject'] as const)('a panel that goes while the save is out says nothing when it ends (%s)', async (end) => {
        const { out, save } = heldSave();
        const { unmount, notify } = draw({ transcriptHints: () => Promise.reject(BAD), transcriptSaveHints: save });
        await open();
        await agree();
        await waitFor(() => expect(out).toHaveLength(1));
        unmount();
        await act(async () => out[0]![end](new Error('too late')));
        expect(notify).not.toHaveBeenCalled();
        expect(toastTexts()).toEqual([]);
        expect(save).toHaveBeenCalledTimes(1);
      });
    });

    it('once a Retry works a hint joins the saved ones, and each of two quick ones is saved', async () => {
      const read = vi.fn().mockRejectedValueOnce(BAD).mockResolvedValue(['Alice']);
      const save = vi.fn(() => new Promise<void>(() => {}));
      renderHints({ transcriptHints: read, transcriptSaveHints: save });
      await waitFor(() => expect(again()).toBeTruthy());
      await userEvent.click(again()!);
      await screen.findByText('Alice');
      expect(off(box())).toBe(false);
      await userEvent.type(box(), 'Zeph{Enter}Juno{Enter}');
      expect(save.mock.calls).toEqual([[['Alice', 'Zeph']], [['Alice', 'Zeph', 'Juno']]]);
    });
  });

  it('adds a typed term once, whatever its case', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    renderHints({ transcriptHints: async () => ['Alice'], transcriptSaveHints: save });
    await screen.findByText('Alice');

    const input = screen.getByPlaceholderText('Add a term…');
    fireEvent.change(input, { target: { value: 'alice' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'Zeph' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(['Alice', 'Zeph']);
  });

  it('does not offer a name accepted while the suggestion request was still in flight', async () => {
    let resolveSuggest: (value: { terms: string[]; found: number }) => void = () => {};
    const save = vi.fn().mockResolvedValue(undefined);
    const notify = renderHints({
      transcriptSaveHints: save,
      transcriptSuggestHints: () => new Promise((resolve) => (resolveSuggest = resolve)),
    });
    await screen.findByText('Vocabulary hints');

    suggest();
    const input = screen.getByPlaceholderText('Add a term…');
    fireEvent.change(input, { target: { value: 'Alice' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(save).toHaveBeenCalledWith(['Alice']));
    await act(async () => resolveSuggest({ terms: ['Alice', 'Zeph'], found: 2 }));

    expect(screen.queryByRole('button', { name: '+ Alice' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ Zeph' })).toBeTruthy();
    expect(notify).toHaveBeenLastCalledWith('Found 1 new suggestion.');
  });

  it('splits a typed or pasted list on commas so no term can hold one', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    renderHints({ transcriptSaveHints: save });
    await screen.findByText('Vocabulary hints');

    const input = screen.getByPlaceholderText('Add a term…');
    fireEvent.change(input, { target: { value: ' Juno,  Zeph , ,juno ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(save).toHaveBeenCalledWith(['Juno', 'Zeph']));
  });
});

describe('the running phase progress bar', () => {
  it('is the real ProgressBar primitive, named and announcing its value, not a hand-drawn div', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'running', percent: 63 }}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    const bar = screen.getByRole('progressbar', { name: 'Comparison progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('63');
  });
});

describe('CompareRun for an Audacity project', () => {
  it('words the setup, the gate and the export for Audacity, never REAPER', async () => {
    const props = {
      chapterTitle: 'Chapter 1',
      state: WIRE_TRANSCRIPT,
      notify: vi.fn(),
      reviewingLast: false,
      onReviewLast: vi.fn(),
      onCloseLast: vi.fn(),
      foundHere: 0,
    };
    render(
      <ApiProvider api={createMockApi({}, { daw: { daw: 'Audacity' } })}>
        <CompareRun {...props} dawFileLinked={false} />
      </ApiProvider>,
    );
    expect(await screen.findAllByText(/Link the Audacity project to start a comparison/)).toHaveLength(2);
    // The reason is the button's description and, in sight, beside it (alignment audit XPC-15); the setup draws no intro sentence.
    expect(screen.queryByText(/Transcribes the/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/REAPER/);
  });
});

describe('CompareRun starting values from Settings', () => {
  it('starts on the longest chunk the stored model allows, never on one it disables', async () => {
    const field = (key: string, effectiveValue: string) => ({ key, effectiveValue }) as never;
    const settingsForScope = vi.fn().mockResolvedValue({ TranscriptCompare: [field('model_size', 'large-v3'), field('chunk_seconds', '600')] });
    render(
      <ApiProvider api={createMockApi({ settingsForScope })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'idle' }}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    const group = await screen.findByRole('group', { name: 'Piece length' });
    await waitFor(() => expect(settingsForScope).toHaveBeenCalled());
    await waitFor(() => {
      const chosen = within(group)
        .getAllByRole('button')
        .filter((button) => button.getAttribute('aria-pressed') === 'true');
      expect(chosen.map((button) => button.textContent)).toEqual(['60 s']);
    });
  });

  it('says so when the stored chunk is not one of its choices, instead of silently starting on 60 s', async () => {
    const field = (key: string, effectiveValue: string) => ({ key, effectiveValue }) as never;
    const settingsForScope = vi.fn().mockResolvedValue({ TranscriptCompare: [field('chunk_seconds', 'abc')] });
    const notify = vi.fn();
    render(
      <ApiProvider api={createMockApi({ settingsForScope })}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{ ...WIRE_TRANSCRIPT, phase: 'idle' }}
          notify={notify}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining(', abc (invalid), is not one this panel offers; starting on 60 s')));
  });
});

describe('CompareRun focus when the phase changes (#4513)', () => {
  const view = (state: Parameters<typeof CompareRun>[0]['state'], api = createMockApi()) => (
    <ApiProvider api={api}>
      <CompareRun
        chapterTitle="Chapter 1"
        state={state}
        notify={vi.fn()}
        dawFileLinked
        reviewingLast={false}
        onReviewLast={vi.fn()}
        onCloseLast={vi.fn()}
        foundHere={2}
      />
    </ApiProvider>
  );
  const running = { ...WIRE_TRANSCRIPT, phase: 'running' as const };
  const success = { ...WIRE_TRANSCRIPT, phase: 'success' as const, rows: WIRE_DISCREPANCIES };

  /** Starts in setup with focus on a setting, and lets the run begin: focus follows to the running block. */
  function started() {
    const api = createMockApi();
    const { rerender } = render(view(WIRE_TRANSCRIPT, api));
    screen.getByRole('button', { name: 'Tiny' }).focus();
    rerender(view(running, api));
    const block = document.activeElement as HTMLElement;
    expect(block.contains(screen.getByRole('button', { name: 'Cancel' }))).toBe(true);
    return { block, finish: () => rerender(view(success, api)) };
  }

  it('follows the block while it still has focus', () => {
    const { finish } = started();
    finish();
    expect(document.activeElement?.contains(screen.getByRole('button', { name: 'New comparison' }))).toBe(true);
  });

  it('moves nothing once the narrator has pressed elsewhere', () => {
    const { block, finish } = started();
    fireEvent.pointerDown(document.body);
    block.blur();
    finish();
    expect(document.activeElement).toBe(document.body);
  });
});

// The log at Normal keeps the lines that name the model, by its new words and by the old ones an earlier log holds (#4923).
describe('CompareRun live activity at Normal', () => {
  it('shows the model loading line, new or old, and not an unrelated one', () => {
    render(
      <ApiProvider api={createMockApi()}>
        <CompareRun
          chapterTitle="Chapter 1"
          state={{
            ...WIRE_TRANSCRIPT,
            phase: 'running',
            logs: ["Loading the transcription model 'small'...", "Loading Whisper model 'tiny'...", 'An unrelated detail'],
          }}
          notify={vi.fn()}
          dawFileLinked
          reviewingLast={false}
          onReviewLast={vi.fn()}
          onCloseLast={vi.fn()}
          foundHere={0}
        />
      </ApiProvider>,
    );
    expect(screen.getByText("Loading the transcription model 'small'...")).toBeTruthy();
    expect(screen.getByText("Loading Whisper model 'tiny'...")).toBeTruthy();
    expect(screen.queryByText('An unrelated detail')).toBeNull();
  });
});
