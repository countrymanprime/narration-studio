// @vitest-environment jsdom
// Production's recorded figure on the narrator's own rate: the Recorded audio tile, Not recorded yet and the chart's point all read the effective words per finished hour.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../api/ApiContext';
import { chaptersOf } from '../../api/chaptersOf';
import { createMockApi } from '../../api/mockApi';
import { PRODUCTION_SCENARIOS } from '../../api/productionMock';
import { spokenMarked } from '../../clock';
import { StudioProvider } from '../../studio/StudioProvider';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import { hm } from '../schedule/dates';
import { recordedHoursOf, scheduleChapters } from '../schedule/progress';
import { ProductionPage } from './ProductionPage';

afterEach(cleanup);

describe('Production on the narrator’s own rate', () => {
  it('the Recorded audio tile and the chart’s point are the recorded figure at the own rate', async () => {
    // Three chapters of 4,650 words with 3,600, 3,600 and 1,800 s on their tracks and no host value: the own rate is 13,950 words over 2.5 h, 5,580 an hour.
    const list = [0, 1, 2].map((i) => ({
      id: `c${i + 1}`,
      title: `Chapter ${i + 1}`,
      index: i,
      wordCount: 4650,
      status: 'recording' as const,
      contentKind: 'narration' as const,
      recordedSeconds: i < 2 ? 3600 : 1800,
    }));
    const own = 13950 / 2.5;
    const api = createMockApi(
      {
        manuscriptChapters: async () => chaptersOf(list),
      },
      { production: PRODUCTION_SCENARIOS['on-pace'] },
    );
    const plan = api.productionPlan.bind(api);
    api.productionPlan = async () => ({ ...(await plan()), rateBasis: 'own' as const });
    const data = await api.bootstrap();
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <StudioProvider>
            <TooltipProvider>
              <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
                <ProductionPage
                  data={data}
                  go={vi.fn()}
                  notify={vi.fn()}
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
    const expected = recordedHoursOf(scheduleChapters(list), own);
    expect(recordedHoursOf(scheduleChapters(list), 9300)).not.toBeCloseTo(expected);
    const kpis = await screen.findByRole('list', { name: 'Production figures' });
    await waitFor(() => expect(within(kpis).getByText(hm(expected))).toBeTruthy());
    const sentence = await waitFor(() => {
      const text = document.querySelector('.sr-only[id]')?.textContent ?? '';
      expect(text).toContain(`Recorded so far: ${spokenMarked(hm(expected))}`);
      return text;
    });
    expect(sentence).toContain(`of the book’s ${spokenMarked(hm(13950 / own))} of finished audio`);
  });
});
