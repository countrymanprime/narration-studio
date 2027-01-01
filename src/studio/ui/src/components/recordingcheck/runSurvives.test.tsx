// @vitest-environment jsdom
// #4090 item 8: the narrator's check outlives its dialog. Closing it mid-run keeps the run going (waiting chapters still start), shows progress on the
// page, and reopening shows the run; a page loaded mid-run finds it on the host.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { chaptersOf } from '../../api/chaptersOf';
import type { CoverageEngines, CoverageState } from '../../api/contracts/coverage';
import type { ManuscriptChapter } from '../../api/contracts/manuscript';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import type { NarrationApi } from '../../types';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { BackgroundChecks } from './background/BackgroundChecks';
import { openCheckRecordings } from './openCheckRecordings';
import { checkRunStore } from './runStore';

afterEach(() => {
  act(() => {
    for (const entry of overlay.getSnapshot().dialogs) if ('close' in entry) entry.close();
    for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
  });
  cleanup();
});

const chapter = (id: string): ManuscriptChapter => ({ id, title: `Chapter ${id}`, index: 1, wordCount: 100, status: 'recording', recordedSeconds: 600 });
const engines: CoverageEngines = {
  default: 'small',
  defaults: { recheck: false, recheckModel: 'small', recheckBelow: 0.5, workers: 0, chunkSeconds: 300, overlapSeconds: 6, chapters: 1 },
  engines: [{ id: 'small', label: 'Whisper small', family: 'whisper', installState: 'installed' }],
};

function host(state?: CoverageState) {
  const listeners = new Set<(s: CoverageState) => void>();
  const starts: string[] = [];
  let cancelled = 0;
  const api = createMockApi({
    manuscriptChapters: async () => chaptersOf([chapter('a'), chapter('b'), chapter('c')]),
    coverageEngines: async () => engines,
    coverageResult: async (id) => ({ chapterId: id, state: 'never', reasons: [] }),
    coverageState: async () => state ?? { runId: '', phase: 'idle', percent: 0, message: '' },
    subscribeCoverage: (onUpdate) => {
      listeners.add(onUpdate);
      return () => void listeners.delete(onUpdate);
    },
    coverageStart: async (id) => {
      starts.push(id);
      return { status: 'started', state: { runId: `run-${id}`, chapterId: id, phase: 'running', percent: 0, message: '' } };
    },
    coverageCancel: async () => void (cancelled += 1),
  });
  const emit = (next: Partial<CoverageState> & { runId: string; phase: CoverageState['phase'] }) =>
    act(async () => listeners.forEach((l) => l({ percent: 0, message: '', ...next })));
  return { api, starts, emit, cancels: () => cancelled };
}

const page = (api: NarrationApi) =>
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <BackgroundChecks chapterSync={undefined} />
          <main />
        </ChapterTrackStateProvider>
        <OverlayProvider service={overlay} />
      </ApiProvider>
    </MemoryRouter>,
  );

const chip = () => screen.queryByRole('button', { name: /^Recording check:/ });
/** Presses the header's chip and answers the details it opens. */
async function details() {
  const open = screen.queryByRole('dialog', { name: 'Recording check' });
  if (open) return open;
  await userEvent.click(await screen.findByRole('button', { name: /^Recording check:/ }));
  return screen.findByRole('dialog', { name: 'Recording check' });
}
const dialog = () => screen.findByRole('dialog', { name: 'Check recordings' });

describe('a check outlives its dialog (#4090)', () => {
  it('goes on when the dialog is closed, shows on the page, starts the chapter that waited, is there on reopening, and says when it ends', async () => {
    const h = host();
    page(h.api);
    const ended = vi.fn();
    act(() => void openCheckRecordings(['a', 'b'], { onClosed: ended }));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 2 chapters' }, { timeout: 4000 }));
    expect(chip()).toBeNull();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(ended).toHaveBeenCalledTimes(1);
    await h.emit({ runId: 'run-a', phase: 'running', percent: 40 });
    expect(chip()!.textContent).toBe('Checking · 20%');
    expect(screen.getAllByRole('status').map((one) => one.textContent)).toContain('The recording check goes on. Its progress stays on screen.');
    const shown = await details();
    expect(shown.textContent).toContain('Checking a chapter · 20%');
    expect(shown.textContent).toContain('0 of 2 checked');
    expect(within(shown).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('20');
    expect(within(shown).queryByRole('button', { name: 'Hide' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(h.starts).toEqual(['a', 'b']);
    await userEvent.click(within(await details()).getByRole('button', { name: 'Show' }));
    expect(within(await dialog()).getByRole('button', { name: 'Stop checking' })).toBeTruthy();
    expect(chip()).toBeNull();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Recording check' })).toBeNull();
    expect(chip()!.getAttribute('aria-expanded')).toBe('false');
    await h.emit({ runId: 'run-b', phase: 'complete' });
    expect(chip()).toBeNull();
    expect(
      overlay
        .getSnapshot()
        .toasts.map((t) => t.text)
        .join(' '),
    ).toContain('Checked 2 chapters');
  });

  it('is found again after a page load, and stopped from the page', async () => {
    const h = host({ runId: 'run-a', chapterId: 'a', phase: 'running', percent: 30, message: '' });
    page(h.api);
    const found = await details();
    expect(within(found).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('30');
    await userEvent.click(within(found).getByRole('button', { name: 'Stop checking' }));
    expect(h.cancels()).toBe(1);
    expect(h.starts).toEqual([]);
    expect(chip()).toBeNull();
  });

  it('closes the details when the check ends under them, and leaves the keyboard on the page', async () => {
    const h = host({ runId: 'run-a', chapterId: 'a', phase: 'running', percent: 30, message: '' });
    page(h.api);
    await details();
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(screen.queryByRole('dialog', { name: 'Recording check' })).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });

  it('keeps the details closed for a background check that follows one that ended under them', async () => {
    const h = host({ runId: 'run-a', chapterId: 'a', phase: 'running', percent: 30, message: '' });
    page(h.api);
    await details();
    await h.emit({ runId: 'run-a', phase: 'complete' });
    await h.emit({ runId: 'bg-1', chapterId: 'b', phase: 'running', percent: 5, background: true });
    expect(await screen.findByRole('button', { name: /^Background recording check:/ })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not reopen the details by themselves for the next check', async () => {
    const h = host();
    page(h.api);
    act(() => void openCheckRecordings(['a']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 1 chapter' }, { timeout: 4000 }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    await userEvent.click(within(await details()).getByRole('button', { name: 'Stop checking' }));
    expect(chip()).toBeNull();
    act(() => void openCheckRecordings(['b']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 1 chapter' }, { timeout: 4000 }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(chip()).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Recording check' })).toBeNull();
  });

  it('tells the opener again when the run ends, even reopened from the page meanwhile, and leaves the next dialog on the form', async () => {
    const h = host();
    page(h.api);
    const ended = vi.fn();
    act(() => void openCheckRecordings(['a'], { onClosed: ended }));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 1 chapter' }, { timeout: 4000 }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(ended).toHaveBeenCalledTimes(1);
    await userEvent.click(within(await details()).getByRole('button', { name: 'Show' }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(ended).toHaveBeenCalledTimes(2);
    act(() => void openCheckRecordings(['a']));
    expect(await within(await dialog()).findByRole('button', { name: 'Check 1 chapter' }, { timeout: 4000 })).toBeTruthy();
  });

  it('stops the whole run when the check is cancelled elsewhere: the next chapter does not start', async () => {
    const h = host();
    page(h.api);
    act(() => void openCheckRecordings(['a', 'b']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 2 chapters' }, { timeout: 4000 }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    await h.emit({ runId: 'run-a', phase: 'cancelled' });
    expect(h.starts).toEqual(['a']);
    expect(chip()).toBeNull();
  });

  it('offers a chapter it was opened for, that the run does not have, to wait its turn', async () => {
    const h = host();
    page(h.api);
    act(() => void openCheckRecordings(['a']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 1 chapter' }, { timeout: 4000 }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    act(() => void openCheckRecordings(['c']));
    await within(await dialog()).findByText(/not part of this check/);
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Check after these' }));
    expect((await dialog()).textContent).not.toContain('not part of this check');
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(h.starts).toEqual(['a', 'c']);
  });

  it('keeps the chapters a model was asked for, so the download starts them from whichever dialog shows it', async () => {
    const h = host();
    let missing = true;
    const starts: string[] = [];
    const api: NarrationApi = {
      ...h.api,
      coverageStart: async (id, options) => {
        if (!missing) return h.api.coverageStart(id, options);
        starts.push(id);
        return {
          status: 'asset_required',
          model: {
            id: 'small',
            displayName: 'Small',
            publisher: 'p',
            version: '1',
            license: 'MIT',
            licenseUrl: 'https://x.test',
            modelCardUrl: 'https://x.test',
            provenanceUrl: 'https://x.test',
          },
          installState: 'not_installed',
          downloadSize: 1,
          diskSize: 1,
          installPath: 'C:/models',
        } as Awaited<ReturnType<NarrationApi['coverageStart']>>;
      },
      whisperInstall: async () => ({ id: 'job-1', modelId: 'small', phase: 'success', message: 'Installed', percent: 100 }) as never,
      whisperInstallState: async () => ({ id: 'job-1', modelId: 'small', phase: 'success', message: 'Installed', percent: 100 }) as never,
    };
    page(api);
    act(() => void openCheckRecordings(['a', 'b']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 2 chapters' }, { timeout: 4000 }));
    await screen.findByRole('button', { name: 'Download model' });
    act(() => overlay.getSnapshot().dialogs.forEach((entry) => 'close' in entry && entry.close()));
    act(() => void openCheckRecordings([]));
    missing = false;
    await userEvent.click(await screen.findByRole('button', { name: 'Download model' }));
    await vi.waitFor(() => expect(h.starts).toEqual(['a']));
    expect(starts).toEqual(['a']);
  });

  it('drops a held download when another project is attached, the shell down or not, and keeps it when the switch is refused', () => {
    let attach: (state: { attached: boolean; reason?: string }) => void = () => undefined;
    const h = host();
    const store = checkRunStore(h.api, { subscribeProjectAttach: (on) => ((attach = on), () => undefined) }, { toast: () => undefined });
    const cleared = vi.spyOn(store, 'clearAsk');
    attach({ attached: false, reason: 'The app is busy.' });
    expect(cleared).not.toHaveBeenCalled();
    attach({ attached: true });
    expect(cleared).toHaveBeenCalledTimes(1);
  });
});

// A take stops the narrator's check and the run goes on by itself after it (#5114).
describe('a check waits for a take', () => {
  const started = async () => {
    const h = host();
    page(h.api);
    act(() => void openCheckRecordings(['a', 'b']));
    await userEvent.click(await within(await dialog()).findByRole('button', { name: 'Check 2 chapters' }, { timeout: 4000 }));
    await h.emit({ runId: 'run-a', phase: 'running', percent: 40 });
    return h;
  };

  it('says it waits, starts nothing, and starts the stopped chapter first and then the rest once the take is over', async () => {
    const h = await started();
    await h.emit({ runId: 'run-a', phase: 'cancelled', forTake: true });
    expect(within(await dialog()).getByText('Waits for your take')).toBeTruthy();
    expect(within(await dialog()).getByText('Waiting')).toBeTruthy();
    expect(within(await dialog()).queryByText('Done')).toBeNull();
    expect(within(await dialog()).getByRole('button', { name: 'Stop checking' })).toBeTruthy();
    expect(h.starts).toEqual(['a']);
    expect(overlay.getSnapshot().toasts).toEqual([]);

    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(chip()!.textContent).toBe('Check waiting');
    expect((await details()).textContent).toContain('Waits for your take');
    await userEvent.keyboard('{Escape}');

    await h.emit({ runId: '', phase: 'idle', resume: true });
    expect(h.starts).toEqual(['a', 'a']);
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(h.starts).toEqual(['a', 'a', 'b']);
  });

  it('is ended by Stop checking, and a resume after that starts nothing', async () => {
    const h = await started();
    await h.emit({ runId: 'run-a', phase: 'cancelled', forTake: true });
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Stop checking' }));
    await h.emit({ runId: '', phase: 'idle', resume: true });
    expect(h.starts).toEqual(['a']);
  });

  it('is dropped without a word when another project is attached', async () => {
    let attach: (state: { attached: boolean }) => void = () => undefined;
    const h = host();
    const toasts: string[] = [];
    const store = checkRunStore(h.api, { subscribeProjectAttach: (on) => ((attach = on), () => undefined) }, { toast: (text) => toasts.push(text) });
    store.begin(['a', 'b'], 1, {}, 'small', { toast: (text) => toasts.push(text) });
    await vi.waitFor(() => expect(store.get().run.active.a?.phase).toBe('running'));
    await h.emit({ runId: 'run-a', phase: 'cancelled', forTake: true });
    attach({ attached: true });
    await h.emit({ runId: '', phase: 'idle', resume: true });
    expect(store.get().run.step).toBe('idle');
    expect(h.starts).toEqual(['a']);
    expect(toasts).toEqual([]);
  });
});
