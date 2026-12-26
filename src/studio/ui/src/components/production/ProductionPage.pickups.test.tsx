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

async function page(pickupsList: NonNullable<Parameters<typeof createMockApi>[0]>['pickupsList']) {
  const api = createMockApi({ manuscriptChapters: async () => chaptersOf(chapters), pickupsList });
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
  return { notify };
}

describe('Production’s pickup chapters', () => {
  it('tells a blank heading apart by its place, and never shows the id of a chapter the book does not hold', async () => {
    await page(async () => ({ pickups: ['c1', 'c2', 'zzz-orphan-id'].map(line), leftOut: [] }));
    const next = await screen.findByRole('list', { name: 'Next up' });
    fireEvent.click(await within(next).findByRole('button', { name: '3 chapters' }));
    const names = within(screen.getByRole('list', { name: 'Chapters with open pickups' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(names).toEqual(['Chapter 1', 'Untitled chapter (2 of 2)', 'Unknown chapter']);
  });

  it('says the pickup list could not be read, and Retry reads it again', async () => {
    let failing = true;
    const { notify } = await page(async () => {
      if (failing) throw new Error('the list file is locked');
      return { pickups: [line('c1')], leftOut: [] };
    });
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('the list file is locked'), 'error', expect.anything()));
    const action = notify.mock.calls.find((call) => String(call[0]).includes('locked'))![2] as ToastAction;
    expect(screen.queryByText(/Pickup session/)).toBeNull();
    failing = false;
    act(() => action.onAction());
    expect(await screen.findByText('Pickup session · 1 line')).toBeTruthy();
  });
});
