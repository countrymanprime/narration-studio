// @vitest-environment jsdom
// Production's lists of pickup chapters: a chapter with no heading or one the book does not hold, and a list that cannot be read.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../api/ApiContext';
import { chaptersOf } from '../../api/chaptersOf';
import { createMockApi } from '../../api/mockApi';
import { StudioProvider } from '../../studio/StudioProvider';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import type { PickupItem } from '../../api/contracts/pickups';
import type { ToastAction } from '../primitives/Toast';
import { ProductionPage } from './ProductionPage';

afterEach(cleanup);

const line = (chapterId: string): PickupItem => ({
  id: `p-${chapterId}`,
  chapterId,
  paragraphId: null,
  paragraph: null,
  time: null,
  at: null,
  type: 'misread',
  script: 'the',
  context: 'the',
  source: 'proof',
  confidence: null,
  confReason: '',
  included: true,
  done: false,
  waiting: false,
});

const chapters = ['Chapter 1', ''].map((title, i) => ({
  id: `c${i + 1}`,
  title,
  index: i,
  wordCount: 1000,
  status: 'recording' as const,
  contentKind: 'narration' as const,
}));

async function page(pickupsList: NonNullable<Parameters<typeof createMockApi>[0]>['pickupsList'], list = chapters) {
  const events: (() => void)[] = [];
  const api = createMockApi({
    manuscriptChapters: async () => chaptersOf(list),
    pickupsList,
    subscribePickups: (listener) => {
      events.push(() => listener({} as never));
      return () => {};
    },
  });
  const data = await api.bootstrap();
  const notify = vi.fn();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <TooltipProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
              <ProductionPage
                data={data}
                go={vi.fn()}
                notify={notify}
                goToScript={vi.fn()}
                goToBooth={vi.fn()}
                refreshBootstrap={async () => {}}
                dawConnectGraceMs={0}
              />
            </ChapterTrackStateProvider>
          </TooltipProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  // A marker the DAW reports: the page reads the list again.
  return { notify, pickupsEvent: () => act(() => events.forEach((event) => event())) };
}

describe('Production’s pickup chapters', () => {
  it('names a blank heading on the recording item by its place', async () => {
    await page(
      async () => ({ pickups: [], leftOut: [] }),
      [...chapters].reverse().map((c, index) => ({ ...c, index })),
    );
    expect(await screen.findByText('Finish recording Untitled chapter (1 of 2)')).toBeTruthy();
  });

  it('tells a blank heading apart by its place, and never shows the id of a chapter the book does not hold', async () => {
    await page(async () => ({ pickups: ['c1', 'c2', 'zzz-orphan-id'].map(line), leftOut: [] }));
    const next = await screen.findByRole('list', { name: 'Next up' });
    fireEvent.click(await within(next).findByRole('button', { name: '3 chapters' }));
    const names = within(screen.getByRole('list', { name: 'Chapters with open pickups' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(names).toEqual(['Chapter 1', 'Untitled chapter (2 of 2)', 'Unknown chapter']);
  });

  it('numbers several chapters the book does not hold, so they read apart', async () => {
    await page(async () => ({ pickups: ['zzz-one', 'zzz-two', 'c1'].map(line), leftOut: [] }));
    const next = await screen.findByRole('list', { name: 'Next up' });
    fireEvent.click(await within(next).findByRole('button', { name: '3 chapters' }));
    expect(
      within(screen.getByRole('list', { name: 'Chapters with open pickups' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Chapter 1', 'Unknown chapter (1 of 2)', 'Unknown chapter (2 of 2)']);
  });

  it('counts no pickups while the list is still being read: a dash, not 0', async () => {
    await page(() => new Promise<never>(() => {}));
    const tiles = await screen.findByRole('list', { name: 'Production figures' });
    expect(within(tiles).getByRole('button', { name: /Open pickups/ }).textContent).toBe('Open pickups—Reading…');
  });

  it('keeps a chapter list open through the second click of a double click', async () => {
    await page(async () => ({ pickups: ['c1', 'c2', 'zzz'].map(line), leftOut: [] }));
    const button = await screen.findByRole('button', { name: '3 chapters' });
    fireEvent.click(button, { detail: 1 });
    fireEvent.click(button, { detail: 2 });
    expect(await screen.findByRole('list', { name: 'Chapters with open pickups' })).toBeTruthy();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('says the pickup list could not be read, and Retry reads it again', async () => {
    let failing = true;
    const { notify } = await page(async () => {
      if (failing) throw new Error('the list file is locked');
      return { pickups: [line('c1')], leftOut: [] };
    });
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'The pickups could not be read: the list file is locked',
        'error',
        expect.anything(),
        undefined,
        undefined,
        expect.any(String),
      ),
    );
    // A dash and "Not read", never 0: zero says there is nothing to do.
    const tile = () => within(screen.getByRole('list', { name: 'Production figures' })).getByRole('button', { name: /Open pickups/ });
    await waitFor(() => expect(tile().textContent).toBe('Open pickups—Not read'));
    const action = notify.mock.calls.find((call) => String(call[0]).includes('locked'))![2] as ToastAction;
    expect(screen.queryByText(/Pickup session/)).toBeNull();
    failing = false;
    act(() => action.onAction());
    expect(await screen.findByText('Pickup session · 1 line')).toBeTruthy();
    expect(tile().textContent).toBe('Open pickups1');
  });

  it('says an unreadable list once however often it is read again, and again only after a read that worked', async () => {
    let failing = true;
    let reads = 0;
    const { notify, pickupsEvent } = await page(async () => {
      reads++;
      if (failing) throw new Error('the list file is locked');
      return { pickups: [line('c1')], leftOut: [] };
    });
    const said = () => notify.mock.calls.filter((call) => String(call[0]).includes('could not be read')).length;
    const readAgain = async () => {
      const before = reads;
      await pickupsEvent();
      await waitFor(() => expect(reads).toBeGreaterThan(before));
      await act(async () => {});
    };
    await waitFor(() => expect(said()).toBe(1));
    await readAgain();
    expect(said()).toBe(1);
    failing = false;
    await readAgain();
    await screen.findByText('Pickup session · 1 line');
    failing = true;
    await readAgain();
    expect(said()).toBe(2);
  });
});
