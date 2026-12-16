// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { folderKey, projectStorageKey } from '../../projectFolder';
import { ChapterTrackStateProvider } from './ChapterTrackState';
import { PROJECT_KEY_COPY } from './trackCopy';
import { SAVED_PROJECT, SavedProjectChip } from './SavedProjectChip';

afterEach(cleanup);

// #3394 (owner, 2026-11-16): a page whose chapter audio comes from the saved file and not from REAPER says so, in one wording, on every page.
const answer = (source: 'live' | 'saved') => async () => ({
  ...(await createMockApi().tracksLive()),
  source,
  reason: source === 'saved' ? ('not_running' as const) : ('' as const),
  message: source === 'saved' ? 'REAPER is not answering, so these are the tracks as of the last save.' : '',
});

/** A stamp that is another one on each call: the project changed since the last read, so a focus reads in full (a window coming back only checks the stamp). */
const movingStamp = () => {
  let n = 0;
  return async () => ({ saved: (n += 1).toString(16).padStart(16, '0'), live: 'absent' as const, revision: '' });
};

function mount(tracksLive: () => ReturnType<ReturnType<typeof answer>>, enabled = true) {
  render(
    <ApiProvider api={createMockApi({ tracksLive, tracksStamp: movingStamp() })}>
      <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled={enabled} notify={vi.fn()}>
        <SavedProjectChip />
      </ChapterTrackStateProvider>
    </ApiProvider>,
  );
}

describe('SavedProjectChip', () => {
  it('says "Saved project" when the tracks are the saved file’s, with the host’s sentence as its hint', async () => {
    const user = userEvent.setup();
    mount(answer('saved'));
    const chip = await screen.findByRole('group', { name: SAVED_PROJECT });
    expect(chip.textContent).toBe('Saved project');
    await user.hover(chip);
    const hint = (await screen.findByRole('tooltip')).textContent ?? '';
    expect(hint).toContain('REAPER is not answering, so these are the tracks as of the last save.');
    // And when they were read, as the audio engine panel's line says it.
    expect(hint).toMatch(/ Read \d+ s ago\.$/);
  });

  // Owner persona C: the chip coming in pushed the header's buttons 90 px. Its place is kept while the tracks are read, with or without the chip.
  it('keeps the chip’s place, hidden from the page and from assistive technology, while REAPER’s own tracks are shown', async () => {
    mount(answer('live'));
    await waitFor(() => expect(document.querySelector('[data-saved-project-slot]')).not.toBeNull());
    expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull();
    const slot = document.querySelector('[data-saved-project-slot]')!;
    expect(slot.getAttribute('aria-hidden')).toBe('true');
    expect(slot.textContent).toBe(SAVED_PROJECT);
  });

  it('draws nothing where no tracks are read at all', async () => {
    mount(answer('live'), false);
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector('[data-saved-project-slot]')).toBeNull();
  });

  // The age is the engine panel's status line's wording (`secondsAgoText`), so past a minute both say "2 min ago", not "125 s ago".
  it('words an age past a minute as the status line does', async () => {
    const user = userEvent.setup();
    mount(answer('saved'));
    const chip = await screen.findByRole('group', { name: SAVED_PROJECT });
    await user.hover(chip);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 125_000);
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toMatch(/ Read 2 min ago\.$/), { timeout: 3000 });
    vi.restoreAllMocks();
  });

  // qa-breaker (#3568, B3): the reason is for the keyboard too, as the disabled Hear button's is.
  it('takes a Tab stop, and focusing it shows the host’s sentence', async () => {
    const user = userEvent.setup();
    mount(answer('saved'));
    const chip = await screen.findByRole('group', { name: SAVED_PROJECT });
    await user.tab();
    expect(document.activeElement).toBe(chip);
    expect((await screen.findByRole('tooltip')).textContent).toContain('as of the last save');
  });

  // qa-breaker (#3568, B1): a read that fails after a saved read leaves the shown tracks the saved file's, so the mark stays.
  it('stays when a read fails after a saved read, and goes when it fails after a live one', async () => {
    let call = 0;
    const kind = (): 'live' | 'saved' => 'saved';
    mount(() => {
      call += 1;
      if (call > 1) return Promise.reject(new Error('REAPER did not answer in time.'));
      return answer(kind())();
    });
    await screen.findByRole('group', { name: SAVED_PROJECT });
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(call).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole('group', { name: SAVED_PROJECT })).toBeTruthy();
    cleanup();
    call = 0;
    mount(() => {
      call += 1;
      if (call > 1) return Promise.reject(new Error('REAPER did not answer in time.'));
      return answer('live')();
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(call).toBeGreaterThan(1));
    expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull();
  });
  it('draws nothing for REAPER’s own tracks', async () => {
    mount(answer('live'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull();
  });

  it('draws nothing before the first read, or when no screen reads tracks', async () => {
    mount(() => new Promise<never>(() => {}));
    expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull();
    cleanup();
    mount(answer('saved'), false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull();
  });

  it('goes away when a later read answers from REAPER', async () => {
    let source: 'live' | 'saved' = 'saved';
    mount(() => answer(source)());
    await screen.findByRole('group', { name: SAVED_PROJECT });
    source = 'live';
    // The shared state reads again on a window focus.
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(screen.queryByRole('group', { name: SAVED_PROJECT })).toBeNull());
  });
});

// The three pages that show a chapter's audio each mount the chip, so none reads the saved file's tracks as current (#3394). A page that dropped it fails here.
describe('the pages that show a chapter’s tracks', () => {
  it.each(['proof/ProofChapterPage.tsx', 'editing/page/EditingBody.tsx', 'pickups/PickupsPage.tsx'])('%s draws the Saved project chip', (file) => {
    expect(readFileSync(join(__dirname, '..', file), 'utf8')).toContain('<SavedProjectChip />');
  });

  // #4303: a copy of the last run's saved tracks draws the mark at once, with its own age and "refreshing" until a read or a stamp check proves it current.
  it('draws for a copy of the last run, with its age, before a read answers', async () => {
    const user = userEvent.setup();
    const stamp = { saved: '00000000000000aa', live: 'absent' as const, revision: '' };
    const api = createMockApi({ tracksLive: () => new Promise<never>(() => {}), tracksStamp: () => new Promise<never>(() => {}) });
    window.localStorage.setItem(
      projectStorageKey(PROJECT_KEY_COPY, 'C:/Projects/Alice'),
      JSON.stringify({
        schema: 1,
        folder: folderKey('C:/Projects/Alice'),
        documentId: 'doc',
        writtenAt: 1,
        tracks: {
          stamp,
          readAt: Date.now() - 60_000,
          path: 'a.rpp',
          source: 'saved',
          reason: 'not_running',
          message: 'REAPER is closed.',
          revision: '',
          outline: [],
        },
      }),
    );
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()} documentId="doc">
          <SavedProjectChip />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    const chip = await screen.findByRole('group', { name: SAVED_PROJECT });
    await user.hover(chip);
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/REAPER is closed\. Last read 1 min ago · refreshing\.$/);
  });
});
