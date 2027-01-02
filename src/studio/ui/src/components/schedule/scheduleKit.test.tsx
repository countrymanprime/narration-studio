// A shared harness for the Schedule page's behaviour tests: the page mounted on the mock host, with the host's calls wrapped so a test can
// count them, hold them, fail them or answer them late.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import type { ChapterStatus, ManuscriptChapter } from '../../api/contracts/manuscript';
import type { ProductionMilestone, ProductionPlan } from '../../api/contracts/production';
import { createMockApi } from '../../api/mockApi';
import type { ProductionSeed } from '../../api/productionMock';
import { OverlayHost } from '../../overlay/OverlayHost';
import { overlay } from '../../overlay/overlayService';
import { StudioProvider } from '../../studio/StudioProvider';
import { createJournal, type Journal } from '../../studio/journal/createJournal';
import type { NarrationApi } from '../../types';
import { WPH } from './estimates';
import { PLATFORM_PROFILES } from './profiles';
import { SchedulePage } from './SchedulePage';
import { chaptersOf } from '../../api/chaptersOf';

export const TODAY = new Date(2026, 9, 1);
export const REC: ProductionMilestone = { name: 'All chapters recorded', dueDate: '2026-10-06', measure: 'rec' };
export const CUSTOM: ProductionMilestone = { name: 'Retail sample', dueDate: '2026-10-12' };

export const chapterList = (statuses: ChapterStatus[]): ManuscriptChapter[] =>
  statuses.map((status, index) => ({ id: `c${index + 1}`, title: `Chapter ${index + 1}`, index, wordCount: WPH, status, contentKind: 'narration' as const }));

export const kit: { journal: Journal; api: NarrationApi } = {} as { journal: Journal; api: NarrationApi };

export function installKit(): void {
  beforeEach(() => {
    kit.journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
  });
  afterEach(() => {
    cleanup();
    overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id));
    act(() => overlay.getSnapshot().dialogs.forEach((entry) => ('close' in entry ? entry.close() : entry.answer(false))));
  });
}

export type Wrap = Partial<
  Pick<
    NarrationApi,
    | 'productionPlan'
    | 'manuscriptChapters'
    | 'productionOverview'
    | 'saveProductionMilestones'
    | 'setProductionDeadline'
    | 'setProductionPayment'
    | 'pickupsList'
  >
>;
export type Mount = {
  seed?: ProductionSeed;
  statuses?: ChapterStatus[];
  /** Replaces host calls; each gets the mock's own as `base`, so a test can delay or fail it and still pass it through. */
  wrap?: (base: NarrationApi) => Wrap;
  /** The page's fixed day; leave out to let the page use the clock (a test with fake timers). */
  today?: Date | null;
  /** Mount the page under the app's store, so the shared chapter list is read again as it is in the app (a test of the list changing under an open dialog). */
  store?: boolean;
  /** Hand the page back while it still reads (a test of the loading state, which holds the read). */
  loading?: boolean;
};

/** Waits for the page's read to end. The loading skeleton draws the "Schedule" heading too, so the heading alone says nothing (#5189). */
export const pageRead = (): Promise<void> => waitFor(() => expect(screen.queryByRole('group', { name: 'Loading the Schedule' })).toBeNull());

export async function mountSchedule({
  seed = {},
  statuses = ['not_started', 'not_started'],
  wrap,
  today = TODAY,
  store = false,
  loading = false,
}: Mount = {}): Promise<NarrationApi> {
  const production: ProductionSeed = { deadline: '2026-10-31', contractedAmount: 250, payment: 'per_finished_hour', milestones: [REC, CUSTOM], ...seed };
  const base = createMockApi(
    {
      manuscriptChapters: async () => chaptersOf(chapterList(statuses)),
      deliveryProfiles: async () => ({
        profiles: [],
        globalDefault: { id: PLATFORM_PROFILES[0].id },
        shippedDefault: { id: PLATFORM_PROFILES[0].id },
        hasProject: true,
        projectChoice: null,
        projectProfile: `${PLATFORM_PROFILES[0].id}@2026-09`,
      }),
    },
    { production },
  );
  kit.api = wrap ? { ...base, ...wrap(base) } : base;
  render(
    <ApiProvider api={kit.api}>
      {store ? (
        <StudioProvider journal={kit.journal}>
          <SchedulePage journal={kit.journal} {...(today ? { today } : {})} />
        </StudioProvider>
      ) : (
        <SchedulePage journal={kit.journal} {...(today ? { today } : {})} />
      )}
      <OverlayHost />
    </ApiProvider>,
  );
  if (!loading) await pageRead();
  return kit.api;
}

/** The reason under a "How many ..." box: the element its aria-describedby names, or null while the box has none. */
export const nReasonNow = (within: { getByLabelText: (text: RegExp) => HTMLElement }): HTMLElement | null => {
  const id = within.getByLabelText(/^How many/).getAttribute('aria-describedby');
  return id ? document.getElementById(id) : null;
};
/** Waits for the dialog's reason slot to say something (the slot itself is always drawn, empty until a refusal), and returns what it says. */
export const slotText = (): Promise<string> =>
  waitFor(() => {
    const text = document.getElementById('milestone-problem')?.textContent ?? '';
    if (!text) throw new Error('the reason slot is empty');
    return text;
  });
/** Waits for that reason. */
export const reasonOf = (within: { getByLabelText: (text: RegExp) => HTMLElement }): Promise<HTMLElement> =>
  waitFor(() => {
    const el = nReasonNow(within);
    if (!el) throw new Error('the N has no reason yet');
    return el;
  });

export const stored = (): Promise<ProductionPlan> => kit.api.productionPlan();
export const toasts = () => overlay.getSnapshot().toasts.map((t) => t.text);

it('builds a chapter list with one narrated chapter per status', () => {
  expect(chapterList(['not_started', 'finalized']).map((c) => c.status)).toEqual(['not_started', 'finalized']);
});
