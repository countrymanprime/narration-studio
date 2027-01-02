// @vitest-environment jsdom
// A failed read of the Script page's cache is said (#3824): the text is drawn without what the read would add, so the page raises the
// host's sentence in one message with no button after it has read again twice itself; the toolbar's Retry reads now (#5046). Over the browser mock host with one read made to refuse.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { CommandRouter } from '../../../input/router';
import { OverlayHost } from '../../../overlay/OverlayHost';
import { overlay } from '../../../overlay/overlayService';
import { StudioProvider } from '../../../studio/StudioProvider';
import type { NarrationApi } from '../../../types';
import { TooltipProvider } from '../../primitives/Tooltip';
import { ScriptPage } from './ScriptPage';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id));
  window.localStorage.clear();
});

function mount(api: NarrationApi) {
  return render(
    <MemoryRouter initialEntries={['/script']}>
      <ApiProvider api={api}>
        <StudioProvider>
          <CommandRouter>
            <TooltipProvider>
              <Routes>
                <Route path="/script" element={<ScriptPage notify={vi.fn()} focusStoryBibleEntity={vi.fn()} />} />
              </Routes>
              <OverlayHost />
            </TooltipProvider>
          </CommandRouter>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
}

/** The mock host with one read refusing while `fails.now` is true; `endJob` says a job ended, so the page reads again all it holds. */
function refusing<K extends keyof NarrationApi>(read: K, sentence: string, base: NarrationApi = createMockApi()) {
  const fails = { now: true };
  const asked = vi.fn();
  const jobEnded = new Set<() => void>();
  const api = {
    ...base,
    [read]: (...args: unknown[]) => {
      asked(...args);
      return fails.now ? Promise.reject(new Error(sentence)) : (base[read] as (...all: unknown[]) => unknown)(...args);
    },
    subscribeJobEnded: (listener: () => void) => {
      jobEnded.add(listener);
      const off = base.subscribeJobEnded(listener as never);
      return () => {
        jobEnded.delete(listener);
        off();
      };
    },
  } as NarrationApi;
  return { api, fails, asked, endJob: () => act(async () => jobEnded.forEach((listener) => listener())) };
}

/** How many times an error toast was raised. */
const raised = (toast: { mock: { calls: unknown[][] } }) =>
  toast.mock.calls.filter(([, options]) => (options as { tone?: string } | undefined)?.tone === 'error').length;

const CUES = 'The dialogue cues could not be read.';
const firstHeading = () => screen.findByRole('heading', { level: 2, name: 'Chapter 1: Down the Rabbit-Hole' }, { timeout: 3000 });
/** Waits out the app's own two reads again (2 s, then 10 s) where nothing is said yet, then finds the message. */
const errorToast = async (sentence: string) => {
  await act(() => vi.advanceTimersByTimeAsync(200));
  for (const wait of [2000, 10_000]) {
    if (screen.queryByText(sentence, { exact: false })) break;
    await act(() => vi.advanceTimersByTimeAsync(wait));
  }
  return screen.findByText(sentence, { exact: false }, { timeout: 3000 });
};
const retry = () => screen.getByRole('button', { name: 'Read again what could not be read' });
const chips = () => screen.queryAllByRole('button', { name: /^Speaker: / }).length;

describe('a failed read on Script', () => {
  it('of the dialogue cues on load draws the text without chips and says the host sentence with no button, and keeps a Retry on the page', async () => {
    const { api } = refusing('guideDialogueCuesIn', CUES);
    mount(api);
    await firstHeading();
    const said = await errorToast(CUES);
    expect(said.closest('[data-tone="error"]')).not.toBeNull();
    expect(retry()).toBeTruthy();
    expect(chips()).toBe(0);
  });

  it('of the cues, then Retry that the host answers: the chips appear and the error goes', async () => {
    const { api, fails, asked } = refusing('guideDialogueCuesIn', CUES);
    mount(api);
    await errorToast(CUES);
    const before = asked.mock.calls.length;
    fails.now = false;
    fireEvent.click(retry());
    await waitFor(() => expect(chips()).toBeGreaterThan(0), { timeout: 3000 });
    await waitFor(() => expect(screen.queryByText(CUES)).toBeNull());
    expect(asked.mock.calls.length).toBe(before + 1);
  });

  it('of the cues that fails again on Retry keeps the sentence and Retry on show', async () => {
    const { api, asked } = refusing('guideDialogueCuesIn', CUES);
    mount(api);
    await errorToast(CUES);
    const before = asked.mock.calls.length;
    fireEvent.click(retry());
    await waitFor(() => expect(asked.mock.calls.length).toBe(before + 1));
    await act(async () => {});
    await errorToast(CUES);
    expect(retry()).toBeTruthy();
    expect(chips()).toBe(0);
  });

  it('of the cues keeps a button on the page once the message has gone, which reads again and says it again (#3850)', async () => {
    const { api, fails, asked } = refusing('guideDialogueCuesIn', CUES);
    mount(api);
    await errorToast(CUES);
    act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
    const again = retry();
    const before = asked.mock.calls.length;
    fireEvent.click(again);
    await waitFor(() => expect(asked.mock.calls.length).toBe(before + 1));
    await errorToast(CUES);
    fails.now = false;
    fireEvent.click(retry());
    await waitFor(() => expect(chips()).toBeGreaterThan(0), { timeout: 3000 });
    expect(screen.queryByRole('button', { name: 'Read again what could not be read' })).toBeNull();
  });

  it('that answers after the page has gone says nothing', async () => {
    const base = createMockApi();
    let refuse: (reason: Error) => void = () => {};
    const api = { ...base, guideDialogueCuesIn: () => new Promise<never>((_, reject) => (refuse = reject)) } as NarrationApi;
    const page = mount(api);
    await firstHeading().catch(() => null);
    page.unmount();
    render(<OverlayHost />);
    await act(async () => refuse(new Error(CUES)));
    expect(screen.queryByText(CUES)).toBeNull();
    expect(overlay.getSnapshot().toasts).toEqual([]);
  });

  it('is said while another read has not answered, and is not raised again when the reads of another chapter run', async () => {
    const base = createMockApi();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const chapterTwo: string[] = [];
    const slow = {
      ...base,
      manuscriptParagraphs: async (chapterId: string) => {
        if (chapterId !== 'chapter-2') return base.manuscriptParagraphs(chapterId);
        chapterTwo.push(chapterId);
        await held;
        return base.manuscriptParagraphs(chapterId);
      },
    } as NarrationApi;
    const { api } = refusing('guideDialogueCuesIn', CUES, slow);
    const toast = vi.spyOn(overlay, 'toast');
    const chapterTwoText = () => document.querySelectorAll('[data-reader] [data-para][data-ch="chapter-2"]').length;
    mount(api);
    await errorToast(CUES);
    expect(chapterTwo).toEqual(['chapter-2']);
    expect(chapterTwoText()).toBe(0);
    expect(raised(toast)).toBe(1);
    await act(async () => release());
    await waitFor(() => expect(chapterTwoText()).toBeGreaterThan(0), { timeout: 3000 });
    await act(async () => {});
    // It is the failure already on show: Chapter 2's read ending does not take the toast away and raise it again.
    expect(raised(toast)).toBe(1);
    expect(screen.getByText(CUES, { exact: false })).toBeTruthy();
    toast.mockRestore();
  });

  it('with no sentence from the host is still said, with Retry', async () => {
    const base = createMockApi();
    mount({ ...base, guideDialogueCuesIn: () => Promise.reject(new Error('')) } as NarrationApi);
    await errorToast('Part of this page could not be read. The host gave no reason.');
    expect(retry()).toBeTruthy();
  });

  it('of both a list and the cues: Retry asks the host for both again', async () => {
    const marks = refusing('marksList', 'The marks could not be read.');
    const cues = refusing('guideDialogueCuesIn', CUES, marks.api);
    mount(cues.api);
    await firstHeading();
    await waitFor(() => expect(marks.asked).toHaveBeenCalled());
    await waitFor(() => expect(cues.asked).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Read again what could not be read' })).not.toBeNull(), { timeout: 3000 });
    await act(async () => {});
    const before = { marks: marks.asked.mock.calls.length, cues: cues.asked.mock.calls.length };
    marks.fails.now = false;
    cues.fails.now = false;
    fireEvent.click(retry());
    await waitFor(() => expect(marks.asked.mock.calls.length).toBe(before.marks + 1));
    await waitFor(() => expect(cues.asked.mock.calls.length).toBe(before.cues + 1));
    await waitFor(() => expect(chips()).toBeGreaterThan(0), { timeout: 3000 });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Read again what could not be read' })).toBeNull(), { timeout: 3000 });
  });

  it('of a chapter’s text leaves the reason and Retry where the text would be, until it is there (#4608)', async () => {
    const { api, fails } = refusing('manuscriptParagraphs', 'This chapter could not be read.');
    mount(api);
    await firstHeading();
    const panel = () => screen.queryAllByRole('region', { name: 'This chapter could not be read' });
    await waitFor(() => expect(panel().length).toBeGreaterThan(0), { timeout: 3000 });
    // The message on top goes by itself; the block does not.
    act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
    expect(panel().length).toBeGreaterThan(0);
    fails.now = false;
    fireEvent.click(within(panel()[0]!).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(document.querySelector('[data-para][data-ch="chapter-1"]')).not.toBeNull(), { timeout: 3000 });
    expect(document.activeElement?.closest('[data-bound]')?.getAttribute('data-ch')).toBe('chapter-1');
  });

  it.each([
    ['scriptPrepList', 'The prep states could not be read.', 'load'],
    ['guideEntities', 'The Story Bible could not be read.', 'load'],
    ['guideTypes', 'The Story Bible types could not be read.', 'load'],
    ['marksList', 'The marks could not be read.', 'load'],
    // A first read of the chapter list that fails is the page's error state (LoadError); a later one keeps the workspace.
    ['manuscriptChapters', 'The chapters could not be read.', 'a later read'],
  ] as const)('of %s ("%s", on %s) says the host sentence, and the page keeps a Retry that reads it again', async (read, sentence, when) => {
    const { api, fails, asked, endJob } = refusing(read, sentence);
    fails.now = when === 'load';
    mount(api);
    if (when !== 'load') {
      await firstHeading();
      fails.now = true;
      await endJob();
    }
    await errorToast(sentence);
    expect(await firstHeading()).toBeTruthy();
    const before = asked.mock.calls.length;
    fails.now = false;
    fireEvent.click(retry());
    await waitFor(() => expect(asked.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Read again what could not be read' })).toBeNull(), { timeout: 3000 });
  });

  // One list for every page (#3658): a job that ends is one read of the chapter list, the store's, and the page follows it; Script has no read of its own for it.
  it('reads the chapter list once when a job ends', async () => {
    const { api, fails, asked, endJob } = refusing('manuscriptChapters', 'The chapters could not be read.');
    fails.now = false;
    mount(api);
    await firstHeading();
    const before = asked.mock.calls.length;
    await endJob();
    await waitFor(() => expect(asked.mock.calls.length).toBeGreaterThan(before));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(asked.mock.calls.length).toBe(before + 1);
  });
});
