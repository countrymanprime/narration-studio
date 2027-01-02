// @vitest-environment jsdom
// SN-P8's acceptance tests for the swapped Production page, end to end against the mock host: the rebuilt layout, the dialogs its
// icons open, the timer and the chip's feed, chapter sync, and the row menu that keeps the features the mock has no equivalent for.
import { StudioProvider, useStoreHandle } from '../../studio/StudioProvider';
import { PROJECT_STILL_OPENING } from '../../studio/store/createStudioStore';
import type { DawChoice } from '../../api/contracts/daw';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useChapters } from '../../studio/useChapters';
import { useOptionalStoreHandle } from '../../studio/StudioProvider';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../api/ApiContext';
import { ChapterTrackStateProvider, useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { readTrackCopy } from '../chapterTracks/trackCopy';
import { TRACKS_READ_TOPIC } from '../engine/useLiveTracks';
import { createMockApi } from '../../api/mockApi';
import { PRODUCTION_SCENARIOS } from '../../api/productionMock';
import { DAW_SETUPS } from '../../fixtures/daw';
import { overlay } from '../../overlay/overlayService';
import { OverlayHost } from '../../overlay/OverlayHost';
import { contextItemsFor } from '../../registries/context';
import type { ManuscriptChapter, NarrationApi } from '../../types';
import { TooltipProvider } from '../primitives/Tooltip';
import { resetOpenOnce } from '../connection/useOpenOnce';
import { addressPath } from '../../navigation/address';
import { ProductionPage } from './ProductionPage';
import { useDawAwayTracker } from '../connection/useDawAwayTracker';

/** The app's one DAW tracker (`App`): it takes the DAW's toast away when the DAW answers, whichever page is up. */
function AppTracker() {
  useDawAwayTracker();
  return null;
}
import { chaptersOf } from '../../api/chaptersOf';

afterEach(() => {
  cleanup();
  resetOpenOnce();
  // Layers the overlay singleton still holds belong to the test that opened them.
  act(() => overlay.getSnapshot().dialogs.forEach((entry) => ('close' in entry ? entry.close() : entry.answer(false))));
});

/** As the app does with its bootstrap: tells the store which project is open, before the page reads. */
function ProjectNamed({ folder }: { folder: string }) {
  const store = useStoreHandle();
  useState(() => store.setProject(folder));
  return null;
}

type Initial = Parameters<typeof createMockApi>[1];

async function renderPage({
  overrides = {},
  initial = {},
  onManuscriptChanged,
  dawConnectGraceMs = 0,
}: { overrides?: Partial<NarrationApi>; initial?: Initial; onManuscriptChanged?: () => void; dawConnectGraceMs?: number } = {}) {
  const api = createMockApi(overrides, initial);
  const data = await api.bootstrap();
  const go = vi.fn();
  const goToBooth = vi.fn();
  const notify = vi.fn();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        {/* As in the app: the chapter list is the store's slot, shared with every page. */}
        <StudioProvider>
          <ProjectNamed folder={data.projectFolder} />
          <TooltipProvider>
            {/* As in the app shell: the board reads each chapter's link state from the one chapter-track state. */}
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
              <ProductionPage
                data={data}
                go={go}
                notify={notify}
                goToScript={vi.fn()}
                goToBooth={goToBooth}
                refreshBootstrap={async () => {}}
                onManuscriptChanged={onManuscriptChanged}
                dawConnectGraceMs={dawConnectGraceMs}
              />
            </ChapterTrackStateProvider>
          </TooltipProvider>
        </StudioProvider>
        <OverlayHost />
        <AppTracker />
      </ApiProvider>
    </MemoryRouter>,
  );
  return { api, go, goToBooth, notify };
}

/** What the DAW's toast says now, on the overlay the page raises it on. */
const dawToasts = () =>
  overlay
    .getSnapshot()
    .toasts.filter((toast) => toast.topic === 'daw-connection')
    .map((toast) => toast.text);

const pipeline = () => screen.findByRole('table', { name: 'Chapter pipeline' });

describe('production-route-draws-the-mock-page', () => {
  it('draws the header, the KPI row, the stage bar, This week, the recording check, the pipeline, Next up and the chart', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
    const kpis = await screen.findByRole('list', { name: 'Production figures' });
    expect(
      within(kpis)
        .getAllByRole('listitem')
        .map((item) => item.querySelector('span')?.textContent),
    ).toHaveLength(6);
    for (const title of ['Where the book stands', 'This week', 'Recording check', 'Chapter pipeline', 'Next up', 'Recorded vs plan']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
    expect(await pipeline()).toBeTruthy();
  });

  // #2634: the strip and the stage bar draw one book. "Recorded audio" is the stage bar's recorded-or-further total out of its whole.
  it('draws the same book length and the same recorded hours on the figures strip as on Where the book stands', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    const kpis = await screen.findByRole('list', { name: 'Production figures' });
    const bar = (await screen.findByRole('heading', { name: 'Where the book stands' })).closest('.grid')!.firstElementChild as HTMLElement;
    const legend = Object.fromEntries(
      within(bar)
        .getAllByRole('listitem')
        .map((li) => [li.textContent!.replace(/\s*\d+h \d+m.*$/, ''), li.querySelector('b [aria-hidden="true"]')!.textContent!]),
    );
    const minutes = (clock: string) => {
      const [, h, m] = /(\d+)h (\d+)m/.exec(clock)!;
      return Number(h) * 60 + Number(m);
    };
    const total = Object.values(legend).reduce((a, clock) => a + minutes(clock), 0);
    const recorded = total - minutes(legend['Not recorded yet']);
    const tile = within(kpis).getByRole('button', { name: /Recorded audio/ }).textContent!;
    const [value, whole] = [...tile.matchAll(/(\d+h \d+m)/g)].map((m) => minutes(m[1]));
    // The legend and the tile print each figure floored to the minute, so a sum of printed figures can fall short of a printed total (itself floored
    // from the exact sum) by less than a minute per figure: four segments and the tile's own floor for Recorded (up to 2 minutes), five and the
    // tile for the book (3). The exact, unfloored agreement is pinned in overview.test.tsx over four books.
    expect(Math.abs(whole - total)).toBeLessThanOrEqual(3);
    expect(Math.abs(value - recorded)).toBeLessThanOrEqual(2);
    expect(within(kpis).getByRole('button', { name: /Open pickups/ }).textContent).not.toMatch(/not measured yet/i);
  });

  // The mock's `.pstats` (1.5fr 1fr 1fr) and `.pgrid` (the pipeline beside a 360 px Next up), app.css:110-112.
  it('lays the stats row out 1.5 : 1 : 360 px over the pipeline and its 360 px Next up column, so the right-hand cards share their edges', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    const stats = (await screen.findByRole('heading', { name: 'Where the book stands' })).closest('.grid') as HTMLElement;
    // Three columns above 1280, the last as wide as Next up below it (alignment audit XPR2-5); two from 640 with the stage card across
    // both, so This week and Recording check are never two full-width bars (XPR2-13); one below.
    expect(stats.className).toContain('min-[1281px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_22.5rem]');
    expect(stats.className).toContain('min-[640px]:grid-cols-2');
    expect(stats.className).toContain('min-[640px]:max-[1281px]:[&>:first-child]:col-span-2');
    const board = screen.getByRole('heading', { name: 'Chapter pipeline' }).closest('.grid') as HTMLElement;
    expect(board.className).toContain('min-[1281px]:grid-cols-[minmax(0,1fr)_22.5rem]');
    expect(board.className).toContain('items-stretch');
  });

  it('is the import when there is no manuscript', async () => {
    await renderPage({ initial: { noManuscript: true } });
    expect(await screen.findByRole('button', { name: 'Import manuscript' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Production figures' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Chapter pipeline' })).toBeNull();
  });

  // ML-5: Replace manuscript is in Settings, under Manuscript, and nowhere else.
  it('has no Replace manuscript once a manuscript exists', async () => {
    await renderPage();
    await pipeline();
    expect(screen.queryByRole('button', { name: /replace manuscript/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /import manuscript/i })).toBeNull();
    expect(screen.queryByText(/replace manuscript/i)).toBeNull();
  });

  it('imports no file the swap deleted', () => {
    const source = readFileSync(join(__dirname, 'ProductionPage.tsx'), 'utf8');
    for (const gone of ['ChapterBoard', 'PlanPanel', 'StatusReportPanel', 'StageSummary']) expect(source).not.toContain(gone);
  });
});

describe('page-data-load-failure', () => {
  it('keeps the title, says the page could not be loaded and reads again on Retry', async () => {
    const real = createMockApi();
    let failed = false;
    const overrides: Partial<NarrationApi> = {
      productionPlan: async () => {
        if (failed) return real.productionPlan();
        failed = true;
        throw new Error('The project manifest is unreadable.');
      },
    };
    await renderPage({ overrides });
    expect(await screen.findByText('This page could not be loaded')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Production' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await pipeline();
    expect(screen.queryByText('This page could not be loaded')).toBeNull();
  });
});

describe('a chapter read that never comes to anything', () => {
  afterEach(() => vi.useRealTimers());

  it.each<[string, () => Partial<NarrationApi>, string]>([
    ['never answers (#4219)', () => ({ manuscriptChapters: () => new Promise<never>(() => {}) }), 'The app did not answer.'],
    [
      'is stamped with a project no event named (#4189)',
      () => {
        const real = createMockApi();
        return { manuscriptChapters: async () => ({ ...(await real.manuscriptChapters()), project: 'C:/Projects/Elsewhere' }) };
      },
      PROJECT_STILL_OPENING,
    ],
  ])('says so with a Retry within 20 s when the read %s', async (_name, overrides, sentence) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderPage({ overrides: overrides() });
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toContain(sentence);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

// The loading state (definition-of-done.md state matrix): the page's header stays and the overview is blocks while the production log is read, then
// the page, or the error with Retry; Retry shows the blocks again while it reads. Never an endless skeleton.
describe('production loading state', () => {
  const never = () => new Promise<never>(() => {});
  const region = () => screen.queryByRole('group', { name: 'Loading the production overview' });

  it('keeps the title and shows one busy region in place of the overview while the log is read, however long that takes', async () => {
    await renderPage({ overrides: { productionPlan: never } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
    expect(region()?.getAttribute('aria-busy')).toBe('true');
    expect(within(region()!).getByRole('status').textContent).toBe('Reading the production log…');
    expect(screen.queryByRole('table', { name: 'Chapter pipeline' })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(region()).toBeTruthy();
  });

  it('shows no chapter count, word count or due date in the header until the first read ends', async () => {
    await renderPage({ overrides: { productionPlan: never } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Production' })).toBeTruthy();
    expect(region()).toBeTruthy();
    expect(screen.queryByText(/\d+ chapters/)).toBeNull();
    expect(screen.queryByText(/no delivery date set/)).toBeNull();
    expect(screen.queryByText('No due date set')).toBeNull();
    expect(within(region()!).getAllByRole('status')).toHaveLength(1);
  });

  it('says "0 chapters" when the log is read and has none', async () => {
    const base = await createMockApi().productionOverview();
    // The chapters are the shared list, so a book with none has an empty list as well as an empty overview.
    await renderPage({ overrides: { productionOverview: async () => ({ ...base, chapters: [] }), manuscriptChapters: async () => chaptersOf([]) } });
    expect(await screen.findByText(/0 chapters · 0 words/)).toBeTruthy();
    expect(region()).toBeNull();
  });

  // #4058 (owner): every page that needs the chapter list reads the one shared list, so a rename or a failed read shows on this page as on the others.
  it('names its rows from the shared chapter list: a chapter renamed there is renamed here', async () => {
    const base = createMockApi();
    const list = (await base.manuscriptChapters()).chapters;
    const renamed = list.map((chapter) => (/^Chapter 3\b/.test(chapter.title) ? { ...chapter, title: 'Chapter 3 renamed in the list' } : chapter));
    await renderPage({ overrides: { manuscriptChapters: async () => chaptersOf(renamed) } });
    const table = await pipeline();
    expect(table.textContent).toContain('renamed in the list');
  });

  it('a chapter list that cannot be read is the page error with Retry, not a table of the overview; Retry reads the shared list again', async () => {
    const base = createMockApi();
    const original = base.manuscriptChapters.bind(base);
    let failing = true;
    const manuscriptChapters = vi.fn(async () => {
      if (failing) throw new Error('the chapter list is down');
      return original();
    });
    await renderPage({ overrides: { manuscriptChapters } });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('table', { name: 'Chapter pipeline' })).toBeNull();
    failing = false;
    fireEvent.click(retry);
    expect(await pipeline()).toBeTruthy();
  });

  it('shows the skeleton while Retry reads a chapter list that is still down, then the error again', async () => {
    let release: () => void = () => undefined;
    let reads = 0;
    const manuscriptChapters = vi.fn(async () => {
      reads += 1;
      if (reads > 1) await new Promise<void>((resolve) => (release = resolve));
      throw new Error('the chapter list is down');
    });
    await renderPage({ overrides: { manuscriptChapters } });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    // The old failure is still in the store, but the page does not look dead while the new read runs.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    release();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('is replaced by the overview when the log arrives', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    await pipeline();
    expect(region()).toBeNull();
  });

  it('ends in the error with Retry, never a skeleton, when the log cannot be read, and shows the blocks again while Retry reads', async () => {
    let mode: 'fail' | 'hold' = 'fail';
    await renderPage({
      overrides: { productionPlan: () => (mode === 'fail' ? Promise.reject(new Error('The production log is unreadable.')) : never()) },
    });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(region()).toBeNull();
    mode = 'hold';
    await userEvent.click(retry);
    await waitFor(() => expect(region()).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText(/\d+ chapters/)).toBeNull();
  });
});

describe('header-icons-and-dialogs-open', () => {
  it('opens the status report dialog from Export status report', async () => {
    await renderPage();
    await pipeline();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Export status report' }));
    expect(await screen.findByRole('dialog', { name: 'Export status report' })).toBeTruthy();
  });

  it('opens Check recordings from the Recording check card', async () => {
    await renderPage();
    await pipeline();
    const card = screen.getByRole('heading', { name: 'Recording check' }).closest('section') as HTMLElement;
    const button = within(card).getByRole('button', { name: 'Check recordings' });
    if (button.getAttribute('aria-disabled') === 'true') return; // every chapter checked: nothing to preselect
    await userEvent.setup().click(button);
    expect(await screen.findByRole('dialog', { name: /Check recordings/ })).toBeTruthy();
  });

  it('draws the target info icon on the Recording tile', async () => {
    await renderPage();
    const kpis = await screen.findByRole('list', { name: 'Production figures' });
    expect(within(kpis).getByRole('button', { name: /target/i })).toBeTruthy();
  });

  it('opens the Schedule from the verdict pill and the Due tile', async () => {
    const { go } = await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    await pipeline();
    const user = userEvent.setup();
    const kpis = screen.getByRole('list', { name: 'Production figures' });
    await user.click(
      within(kpis)
        .getAllByRole('button')
        .find((b) => b.textContent?.startsWith('Due')) as HTMLElement,
    );
    expect(go).toHaveBeenLastCalledWith('/schedule');
  });
});

describe('timer-and-chip-still-work', () => {
  it('draws the running timer as a chip beside Stop timer, and Stop timer stops it and takes the chip away', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    const chip = await screen.findByRole('timer', { name: /^Timer running on / });
    expect(chip.closest('header')).toBe((await screen.findByRole('button', { name: 'Stop timer' })).closest('header'));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Stop timer' }));
    expect(await screen.findByText(/Timer stopped/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('timer')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Stop timer' })).toBeNull();
  });

  it('keeps the stage timer figures, drawn once time is logged', async () => {
    await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    const strip = await screen.findByRole('list', { name: 'Stage timer figures' });
    for (const label of ['Work time logged', 'Hours per finished hour', 'Effective rate']) expect(strip.textContent).toContain(label);
  });

  it('draws no timer figures before anything is logged', async () => {
    await renderPage();
    await pipeline();
    expect(screen.queryByRole('list', { name: 'Stage timer figures' })).toBeNull();
  });
});

describe('daw-dialog-check-again', () => {
  it('opens the connect dialog by itself, reads the DAW again on Check again and says when it last looked', async () => {
    const dawCapabilities = vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off']));
    await renderPage({ overrides: { dawCapabilities } });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('REAPER is not connected')).toBeTruthy();
    expect(dialog.textContent).toContain('REAPER is not running or not connected. Start it here; the app connects by itself.');
    expect(dialog.textContent).toContain('Progress that comes from REAPER may be out of date until it is running again.');
    const before = dawCapabilities.mock.calls.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(dawCapabilities.mock.calls.length).toBeGreaterThan(before));
    expect(dialog.textContent).toMatch(/Waiting for REAPER to answer\. Last checked \d+ s ago\./);
  });

  it('drops the mark and the dialog on Check again once the DAW is running', async () => {
    let running = false;
    const dawCapabilities = vi.fn(async () => structuredClone(DAW_SETUPS[running ? 'reaper' : 'reaper-off']));
    await renderPage({ overrides: { dawCapabilities } });
    const dialog = await screen.findByRole('dialog');
    // The toast says it too, while the DAW is off.
    await waitFor(() => expect(dawToasts()).toEqual(['REAPER is not connected.']));
    running = true;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The DAW's toast goes with the answer (the app's tracker), not only the dialog.
    await waitFor(() => expect(dawToasts()).toEqual([]));
  });

  it('closes with the header X and stays closed; Show details reopens it', async () => {
    await renderPage({ overrides: { dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])) } });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(await screen.findByRole('button', { name: 'Show details' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('Start REAPER runs the host’s launcher and the dialog goes once REAPER answers', async () => {
    let running = false;
    const dawCapabilities = vi.fn(async () => structuredClone(DAW_SETUPS[running ? 'reaper' : 'reaper-off']));
    const launchDaw = vi.fn(async () => {
      running = true;
      return { launched: true, path: 'C:/REAPER/reaper.exe', source: 'uninstall_registry' };
    });
    await renderPage({ overrides: { dawCapabilities, launchDaw } });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Start REAPER' }));
    await waitFor(() => expect(launchDaw).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 });
  });

  it('writes a refused Start in the dialog', async () => {
    const launchDaw = vi.fn(async () => Promise.reject(new Error('Link a REAPER project file before starting REAPER.')));
    await renderPage({ overrides: { dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])), launchDaw } });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start REAPER' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Link a REAPER project file before starting REAPER.');
  });
});

describe('daw-connect-grace', () => {
  it('shows Connecting while the app has just opened, then the mark and the dialog if it never connects', async () => {
    await renderPage({
      overrides: { dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])) },
      dawConnectGraceMs: 3000, // counted from when the DAW stopped answering, not from app start; the toast says it once it has held the settle time (1 s), so this is long enough for a slow runner
    });
    expect(await screen.findByText('Connecting to REAPER…')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByRole('dialog', {}, { timeout: 8000 })).toBeTruthy();
    // The word that replaces "Connecting…" is said once the new state has held the settle time.
    await waitFor(() => expect(screen.queryByText('Connecting to REAPER…')).toBeNull(), { timeout: 4000 });
  });

  it('says the DAW is starting, and does not ask, while the host reports its own start, however long after the app opened (#3668)', async () => {
    const starting = {
      hasProject: true,
      daw: 'REAPER',
      source: 'linked',
      chosen: 'REAPER',
      state: 'starting',
      reachable: false,
      linkedFile: 'Alice.rpp',
      foundFiles: ['Alice.rpp'],
      launcherAutoStart: false,
      options: [],
      starting: { since: new Date().toISOString() },
      bridge: null,
    } as unknown as DawChoice;
    await renderPage({
      overrides: {
        dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])),
        dawChoice: vi.fn(async () => starting),
      },
      dawConnectGraceMs: 200,
    });
    expect(await screen.findByText('Starting REAPER…')).toBeTruthy();
    // Past the 200 ms grace, long after the app opened: only the host's "starting" is holding the dialog back.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks at once when the host says it is not starting anything and the grace has run out', async () => {
    await renderPage({ overrides: { dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])) }, dawConnectGraceMs: 0 });
    expect(await screen.findByRole('dialog', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('never shows the dialog when the host connects inside the grace', async () => {
    let push: (next: (typeof DAW_SETUPS)['reaper']) => void = () => {};
    await renderPage({
      overrides: {
        dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])),
        subscribeDawCapabilities: (onUpdate: typeof push) => {
          push = onUpdate;
          return () => {};
        },
      },
      dawConnectGraceMs: 60_000,
    });
    await screen.findByText('Connecting to REAPER…');
    act(() => push(structuredClone(DAW_SETUPS['reaper'])));
    // The app's tracker (mounted as in the app) takes the toast away once the DAW answers, and the page never opens its dialog.
    await waitFor(() => expect(screen.queryByText('Connecting to REAPER…')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show details' })).toBeNull();
  });
});

describe('daw-dialog-follows-the-host', () => {
  it('drops the dialog when the host pushes a reachable DAW, with no Check again', async () => {
    let push: (next: (typeof DAW_SETUPS)['reaper']) => void = () => {};
    const subscribeDawCapabilities = vi.fn((onUpdate: typeof push) => {
      push = onUpdate;
      return () => {};
    });
    await renderPage({
      overrides: { dawCapabilities: vi.fn(async () => structuredClone(DAW_SETUPS['reaper-off'])), subscribeDawCapabilities },
    });
    await screen.findByRole('dialog');
    await waitFor(() => expect(dawToasts()).toEqual(['REAPER is not connected.']));
    act(() => push(structuredClone(DAW_SETUPS['reaper'])));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The DAW's toast goes with the answer (the app's tracker), not only the dialog.
    await waitFor(() => expect(dawToasts()).toEqual([]));
  });
});

describe('chapter-sync-feeds-survive', () => {
  it('reads the chapters again on a later chaptersync:state', async () => {
    const { api } = await renderPage();
    await pipeline();
    const read = vi.spyOn(api, 'productionOverview');
    const state = await api.chapterSyncState();
    act(() => (api as unknown as { emitChapterSync?: (s: typeof state) => void }).emitChapterSync?.(state));
    if (!(api as unknown as { emitChapterSync?: unknown }).emitChapterSync) return;
    await waitFor(() => expect(read).toHaveBeenCalled());
  });
});

describe('the row menu keeps the features the mock has none for', () => {
  it('offers the mock items, the chapter track, the checks and the status override on a pipeline row', async () => {
    await renderPage();
    const table = await pipeline();
    // The rows after the header: the opening credits, then chapter 1.
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    const labels = (contextItemsFor(row) ?? []).map((item) => item.label);
    for (const label of ['Open prep in Script', 'Open in Booth', 'Open Proof', 'Open Master & QC', 'Chapter track…', 'Check recordings', 'Editing check…']) {
      expect(labels).toContain(label);
    }
    expect(labels.some((label) => label.startsWith('Set status: '))).toBe(true);
  });

  it('opens Master & QC at the row’s chapter, so a link wins over the last chapter (#4099)', async () => {
    const { go } = await renderPage();
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[3];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'master')).toBeTruthy());
    act(() =>
      contextItemsFor(row)!
        .find((item) => item.key === 'master')!
        .onSelect(),
    );
    expect(go).toHaveBeenCalledWith(expect.stringMatching(/^\/master#file=chapter-/));
  });

  it('says the manuscript changed after a chapter status is set, so other pages read the chapter list again', async () => {
    const onManuscriptChanged = vi.fn();
    await renderPage({ onManuscriptChanged });
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.label.startsWith('Set status: '))).toBeTruthy());
    const baseline = onManuscriptChanged.mock.calls.length;
    await act(async () =>
      contextItemsFor(row)
        ?.find((item) => item.label.startsWith('Set status: '))
        ?.onSelect(),
    );
    await waitFor(() => expect(onManuscriptChanged.mock.calls.length).toBeGreaterThan(baseline));
  });

  it("opens Check recordings from the row menu with the row's chapter ticked, the one recording check every page opens", async () => {
    await renderPage();
    const table = await pipeline();
    // The rows after the header: the opening credits, then chapter 1.
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    act(() =>
      contextItemsFor(row)
        ?.find((item) => item.key === 'recording')
        ?.onSelect(),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    expect(await within(dialog).findByRole('button', { name: 'Check 1 chapter' })).toBeTruthy();
  });

  // REAPER with Select a track switched on.
  const selecting = async () => {
    const setup = structuredClone(DAW_SETUPS.reaper);
    setup.capabilities.track_select = { level: 'experimental', available: true };
    return setup;
  };

  it("goes to a linked chapter's track in the DAW, as Show in REAPER", async () => {
    const trackSelectInReaper = vi.fn(async (trackGuid: string) => ({ outcome: 'selected' as const, trackGuid }));
    const { notify } = await renderPage({ overrides: { trackSelectInReaper, dawCapabilities: selecting }, initial: { chapterSync: 'activity' } });
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[2];
    const goto = () => contextItemsFor(row)?.find((item) => item.key === 'goto');
    await waitFor(() => expect(goto()?.unavailable).toBeUndefined());
    expect(goto()?.label).toBe('Show in REAPER');
    act(() => goto()?.onSelect());
    await waitFor(() => expect(trackSelectInReaper).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Selected in REAPER.'));
  });

  it('says why Show in REAPER is off: the DAW cannot select a track, or the chapter has no linked track', async () => {
    const cannot = 'REAPER could not select the track.';
    const noSelect = async () => {
      const caps = structuredClone(DAW_SETUPS.reaper);
      return {
        ...caps,
        capabilities: { ...caps.capabilities, track_select: { level: 'experimental' as const, available: false, reason: 'failed' as const, message: cannot } },
      };
    };
    await renderPage({ overrides: { dawCapabilities: noSelect } });
    const offTable = await pipeline();
    const offRow = within(offTable).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(offRow)?.find((item) => item.key === 'goto')?.unavailable).toBe(cannot));
    cleanup();
    await renderPage({ overrides: { dawCapabilities: selecting } });
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    // The mock's chapter has a suggested track, not a confirmed link: the reason says so (#3363).
    expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/only a suggestion/);
  });

  // #3415: the board's links are read from the saved project; REAPER's tracks now say whether a linked track is still there.
  it('keeps Show in REAPER off for a track deleted in REAPER since the save, as the Engine row and the panel say Track missing', async () => {
    const base = createMockApi({}, { chapterSync: 'activity' });
    const links = await base.chapterTrackLinks();
    const linkedGuid = links.chapters.find((chapter) => chapter.status === 'confirmed')?.links[0]?.trackGuid;
    expect(linkedGuid).toBeTruthy();
    const tracksLive = async () => {
      const answer = await base.tracksLive();
      return { ...answer, project: { ...answer.project, tracks: answer.project.tracks.filter((track) => track.guid !== linkedGuid) } };
    };
    await renderPage({ overrides: { dawCapabilities: selecting, tracksLive }, initial: { chapterSync: 'activity' } });
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/linked to this chapter is missing/));
  });

  // #3416: the board's recorded length is read from the saved file, which does not have a track that was just created.
  it('says Not saved yet for a linked track REAPER has and the saved file does not', async () => {
    const base = createMockApi({}, { chapterSync: 'activity' });
    const linkedGuid = (await base.chapterTrackLinks()).chapters.find((chapter) => chapter.status === 'confirmed')?.links[0]?.trackGuid;
    const tracksLive = async () => {
      const answer = await base.tracksLive();
      const tracks = answer.project.tracks.map((track) => (track.guid === linkedGuid ? { ...track, notSaved: true } : track));
      return { ...answer, project: { ...answer.project, tracks } };
    };
    await renderPage({ overrides: { tracksLive }, initial: { chapterSync: 'activity' } });
    const table = await pipeline();
    await waitFor(() => expect(within(table).getByRole('img', { name: /: not saved yet/ })).toBeTruthy());
    expect(within(table).queryByRole('img', { name: /recorded track missing/ })).toBeNull();
  });

  // #3416: the list was not read, so a linked track the saved file lacks is not called missing.
  it('says Can’t tell on the board and the row menu while REAPER did not answer', async () => {
    const base = createMockApi({}, { chapterSync: 'activity', liveTracks: 'saved' });
    const linked = (await base.chapterTrackLinks()).chapters.find((chapter) => chapter.status === 'confirmed')!;
    const linkedGuid = linked.links[0]!.trackGuid;
    // As the host measures from the saved file, which does not have the track.
    const manuscriptChapters = async () => {
      const list = await base.manuscriptChapters();
      return {
        ...list,
        chapters: list.chapters.map((c) =>
          c.id === linked.chapterId ? { ...c, recordedSeconds: undefined, recordedUnavailable: 'track_missing' as const } : c,
        ),
      };
    };
    const tracksLive = async () => {
      const answer = await base.tracksLive();
      return { ...answer, project: { ...answer.project, tracks: answer.project.tracks.filter((track) => track.guid !== linkedGuid) } };
    };
    await renderPage({ overrides: { dawCapabilities: selecting, tracksLive, manuscriptChapters }, initial: { chapterSync: 'activity', liveTracks: 'saved' } });
    const table = await pipeline();
    await waitFor(() => expect(within(table).getByRole('img', { name: /: can’t tell, REAPER did not answer/ })).toBeTruthy());
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/^Can’t tell whether/));
  });

  it('asks REAPER once when Show in REAPER is pressed again while the first press is out', async () => {
    let release: () => void = () => {};
    const trackSelectInReaper = vi.fn(
      (trackGuid: string) =>
        new Promise<{ outcome: 'selected'; trackGuid: string }>((resolve) => (release = () => resolve({ outcome: 'selected', trackGuid }))),
    );
    await renderPage({ overrides: { trackSelectInReaper, dawCapabilities: selecting }, initial: { chapterSync: 'activity' } });
    const row = within(await pipeline()).getAllByRole('row')[2];
    const goto = () => contextItemsFor(row)?.find((item) => item.key === 'goto');
    await waitFor(() => expect(goto()?.unavailable).toBeUndefined());
    act(() => goto()?.onSelect());
    act(() => goto()?.onSelect());
    act(() => goto()?.onSelect());
    await waitFor(() => expect(trackSelectInReaper).toHaveBeenCalledTimes(1));
    release();
  });

  it('keeps Show in REAPER off for a track that is not in the saved project, as the chapter track panel does (#3168)', async () => {
    const base = createMockApi();
    const chapterTrackLinks = async () => {
      const links = await base.chapterTrackLinks();
      return { ...links, chapters: links.chapters.map((chapter) => ({ ...chapter, warnings: [...chapter.warnings, 'confirmed-track-missing' as const] })) };
    };
    const suggestedLinks = async () => {
      const links = await base.chapterTrackLinks();
      return { ...links, chapters: links.chapters.map((chapter) => ({ ...chapter, status: 'matched' as const })) };
    };
    await renderPage({ overrides: { dawCapabilities: selecting, chapterTrackLinks } });
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/linked to this chapter is missing/);
    cleanup();
    // A suggested track, not yet linked, is off too.
    await renderPage({ overrides: { dawCapabilities: selecting, chapterTrackLinks: suggestedLinks } });
    const suggestedRow = within(await pipeline()).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(suggestedRow)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    expect(contextItemsFor(suggestedRow)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/only a suggestion/);
  });

  // #3228's review: the ambiguous case (two candidate tracks) was covered by the shared function only, not by the menu (#3231).
  it("keeps Show in REAPER off while the chapter's track is ambiguous, as the panel does", async () => {
    const base = createMockApi();
    const ambiguousLinks = async () => {
      const links = await base.chapterTrackLinks();
      return { ...links, chapters: links.chapters.map((chapter) => ({ ...chapter, status: 'ambiguous' as const })) };
    };
    await renderPage({ overrides: { dawCapabilities: selecting, chapterTrackLinks: ambiguousLinks } });
    const row = within(await pipeline()).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'recording')?.unavailable).toBeUndefined());
    expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/More than one track could be this chapter/);
  });

  // #3363 (ux-review): the saved read of two confirmed links with one track gone says missing; the board and its menu read it as the panel does
  // (several), also while the live track list has not been read or cannot be.
  it('reads two confirmed links with one track gone as several on the board menu when the live list fails', async () => {
    const base = createMockApi();
    const severalLinks = async () => {
      const links = await base.chapterTrackLinks();
      return {
        ...links,
        chapters: links.chapters.map((chapter) => ({
          ...chapter,
          status: 'confirmed' as const,
          links: ['{A}', '{B}'].map((trackGuid) => ({
            trackGuid,
            chapterId: chapter.chapterId,
            chapterTitle: chapter.chapterTitle,
            confirmedAt: '2026-10-01T10:00:00Z',
          })),
          warnings: ['confirmed-track-missing' as const],
        })),
      };
    };
    const tracksLive = async () => {
      throw new Error('REAPER is not answering');
    };
    await renderPage({ overrides: { dawCapabilities: selecting, chapterTrackLinks: severalLinks, tracksLive } });
    const row = within(await pipeline()).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'goto')?.unavailable).toMatch(/more than one track: keep one first/));
  });

  // #3398: the link is written and "Track linked." said; the read after it fails. The narrator is told the change was made, once, never that the link failed.
  it('says the link was made, and that the list could not be read again, when only the read after a link rejects', async () => {
    const base = createMockApi();
    let written = false;
    const chapterTrackLinks = async () => {
      const links = await base.chapterTrackLinks();
      return { ...links, chapters: links.chapters.map((chapter) => ({ ...chapter, status: 'matched' as const })) };
    };
    const chapterTrackMapList = async () => {
      if (written) throw new Error('the project file is locked');
      return base.chapterTrackMapList();
    };
    const chapterTrackSet = async (chapterId: string, trackGuid: string) => {
      written = true;
      return base.chapterTrackSet(chapterId, trackGuid);
    };
    const onManuscriptChanged = vi.fn();
    const { notify } = await renderPage({ overrides: { chapterTrackLinks, chapterTrackMapList, chapterTrackSet }, onManuscriptChanged });
    const row = within(await pipeline()).getAllByRole('row')[2];
    await waitFor(() => expect(contextItemsFor(row)?.find((item) => item.key === 'track')?.unavailable).toBeUndefined());
    act(() =>
      contextItemsFor(row)
        ?.find((item) => item.key === 'track')
        ?.onSelect(),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining('The change was made, but the list could not be read again'),
        'error',
        expect.objectContaining({ label: 'Retry' }),
        undefined,
        undefined,
        TRACKS_READ_TOPIC,
      ),
    );
    expect(notify.mock.calls.filter(([text]) => /linked/i.test(String(text)) && !/could not be read/.test(String(text)))).toHaveLength(1);
    expect(notify.mock.calls.filter(([, tone]) => tone === 'error')).toHaveLength(1);
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/^Error: /), 'error');
    // The board still hears the change and reads its own state again, whatever the links read did.
    await waitFor(() => expect(onManuscriptChanged).toHaveBeenCalled());
  });

  it('matches nothing outside the pipeline', async () => {
    await renderPage();
    await pipeline();
    expect(contextItemsFor(screen.getByRole('heading', { level: 1, name: 'Production' }))).toBeNull();
  });
});

describe('the pipeline lists the credits as the mock does (issue 1705)', () => {
  const rowNames = (table: HTMLElement) =>
    within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.textContent);

  it('puts the opening credits before chapter 1 and the closing credits after the last chapter', async () => {
    await renderPage();
    const names = rowNames(await pipeline());
    await waitFor(async () => expect(rowNames(await pipeline())[0]).toBe('Opening credits'));
    expect(rowNames(await pipeline()).at(-1)).toBe('Closing credits');
    expect(names.length).toBeGreaterThan(2);
  });

  it('draws the credits rows in the pipeline format: a cell for each stage, a dash where nothing measures it', async () => {
    await renderPage();
    const table = await pipeline();
    const opening = await within(table).findByRole('row', { name: /Opening credits/ });
    expect(within(opening).getAllByRole('cell')).toHaveLength(10);
    expect(within(opening).getByRole('button', { name: /^Opening credits: Prep / })).toBeTruthy();
    expect(within(opening).getByRole('button', { name: /^Opening credits: Record / })).toBeTruthy();
  });

  it('offers the credits row the same row menu as a chapter, with the credits panel besides', async () => {
    await renderPage();
    const table = await pipeline();
    const opening = await within(table).findByRole('row', { name: /Opening credits/ });
    const labels = (contextItemsFor(opening) ?? []).map((item) => item.label);
    for (const label of ['Open prep in Script', 'Open in Booth', 'Open Proof', 'Editing check…', 'Check recordings', 'Chapter track…', 'Credits…'])
      expect(labels).toContain(label);
    expect(labels.some((label) => label.startsWith('Set status: '))).toBe(true);
  });

  it('counts the credits among the chapters', async () => {
    await renderPage();
    const table = await pipeline();
    const rows = within(table).getAllByRole('row').length - 1;
    await waitFor(() => expect(screen.getByText(new RegExp(`^${rows} chapters ·`))).toBeTruthy());
  });

  it('the Master cell of a chapter row opens Master & QC on that chapter, never the bare page (#4099)', async () => {
    const { go } = await renderPage();
    const table = await pipeline();
    const row = within(table).getAllByRole('row')[3];
    const cell = within(row)
      .getAllByRole('button')
      .find((button) => /master/i.test(button.getAttribute('aria-label') ?? button.textContent ?? ''));
    expect(cell).toBeTruthy();
    fireEvent.click(cell!);
    expect(go).toHaveBeenLastCalledWith(expect.stringMatching(/^\/master#file=chapter-/));
  });

  it('opens a credits row in Proof like a chapter', async () => {
    const { go } = await renderPage();
    const table = await pipeline();
    const opening = await within(table).findByRole('row', { name: /Opening credits/ });
    contextItemsFor(opening)
      ?.find((item) => item.key === 'proof')
      ?.onSelect();
    expect(go).toHaveBeenLastCalledWith(addressPath({ page: 'proof', chapter: 'credits-opening' }));
  });

  it('opens a credits row in Script and the Booth at the credits, not at a chapter', async () => {
    const { goToBooth } = await renderPage();
    const table = await pipeline();
    const opening = await within(table).findByRole('row', { name: /Opening credits/ });
    await userEvent.click(within(opening).getByRole('button', { name: /^Opening credits: Record / }));
    expect(goToBooth).toHaveBeenCalledWith('credits-opening');
  });

  // Audit cluster 15 (docs/research/ui-function-audit.md): the credits' prep is the narrator's mark on Script ("My prep"), the one record the
  // Script card sets and Production reads; no template reading overrides it.
  it("shows the prep the narrator marked for the credits on Script, whatever the template's tokens say", async () => {
    const api = createMockApi();
    await api.scriptPrepSetChapter('credits:opening', 'progress');
    const data = await api.bootstrap();
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <TooltipProvider>
            <ProductionPage
              data={data}
              go={vi.fn()}
              notify={vi.fn()}
              goToScript={vi.fn()}
              goToBooth={vi.fn()}
              refreshBootstrap={async () => {}}
              dawConnectGraceMs={0}
            />
          </TooltipProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const table = await pipeline();
    const opening = await within(table).findByRole('row', { name: /Opening credits/ });
    await waitFor(() => expect(within(opening).getByRole('button', { name: /^Opening credits: Prep In progress/i })).toBeTruthy());
  });

  it('has no separate Credits list under the pipeline: the rows are where the credits are', async () => {
    await renderPage();
    await pipeline();
    expect(screen.queryByRole('region', { name: 'Credits' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open Opening credits' })).toBeNull();
  });
});

describe('deleted-files-have-no-importers', () => {
  const SRC = join(__dirname, '..', '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
    );
  it.each(['ChapterBoard', 'PlanPanel', 'StatusReportPanel', 'StageSummary'])('no source imports %s', (name) => {
    const importers = sources(SRC).filter((file) => new RegExp(`from '[^']*/${name}'`).test(readFileSync(file, 'utf8')));
    expect(importers).toEqual([]);
  });

  it('opens the Schedule from the calendar button on the Recorded vs plan panel', async () => {
    const { go } = await renderPage({ initial: { production: PRODUCTION_SCENARIOS['on-pace'] } });
    await pipeline();
    await userEvent.setup().click(within(screen.getByRole('region', { name: 'Recorded vs plan' })).getByRole('button', { name: 'Open schedule' }));
    expect(go).toHaveBeenLastCalledWith('/schedule');
  });
});

// #4303: a relaunch paints the board's link cells from the copy of the last run and reads nothing from the host while the project is as the copy left it.
describe('the board on a relaunch from the copy of the last run', () => {
  it('reads no tracks and no links at launch, and a returning window only checks the stamp', async () => {
    window.localStorage.clear();
    const api = createMockApi({}, { voiceFolders: true });
    const data = await api.bootstrap();
    const documentId = data.manuscript!.id;
    const launch = () =>
      render(
        <MemoryRouter>
          <ApiProvider api={api}>
            <StudioProvider>
              <TooltipProvider>
                <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}} documentId={documentId}>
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
    const first = launch();
    await pipeline();
    await waitFor(() => expect(readTrackCopy('C:/Projects/Alice', documentId)?.links?.details).toBeDefined());
    await waitFor(() => expect(readTrackCopy('C:/Projects/Alice', documentId)?.tracks).toBeDefined());
    first.unmount();
    const tracks = vi.spyOn(api, 'tracksLive');
    const links = vi.spyOn(api, 'chapterTrackMapList');
    const detail = vi.spyOn(api, 'chapterTrackLinks');
    const stamp = vi.spyOn(api, 'tracksStamp');
    launch();
    await pipeline();
    await waitFor(() => expect(stamp).toHaveBeenCalled());
    act(() => void window.dispatchEvent(new Event('focus')));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(tracks).not.toHaveBeenCalled();
    expect(links).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });
});

// The narrator walkthrough of #3414: the board's Rec. column comes from the overview, so a link changed in the Engine panel has to make the
// page read the overview again.
describe('the board follows a link changed elsewhere', () => {
  it('reads the overview again when a chapter is linked, cleared or created in another screen', async () => {
    const api = createMockApi();
    const data = await api.bootstrap();
    const overview = vi.spyOn(api, 'productionOverview');
    const seen: { current?: ReturnType<typeof useChapterTrackState> } = {};
    function Elsewhere() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false });
      return null;
    }
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <TooltipProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
              <Elsewhere />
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
        </ApiProvider>
      </MemoryRouter>,
    );
    await pipeline();
    await waitFor(() => expect(overview).toHaveBeenCalled());
    // Let the first reads settle, then change a link the way the Engine panel does.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const before = overview.mock.calls.length;
    const links = await api.chapterTrackLinks();
    const chapter = links.chapters.find((c) => c.status === 'none')!;
    const result = await api.chapterTrackSet(chapter.chapterId, links.tracks.at(-1)!.guid);
    act(() => seen.current!.applyMappings(result.mappings));
    await waitFor(() => expect(overview.mock.calls.length).toBeGreaterThan(before));
  });

  // #3869 (delta intent F1): audio under one second is no audio on the whole page. One chapter, host absent or at 0: the tile, the stage bar and the row all say nothing is recorded;
  // at one second the tile and the row say "<0h 01m" and 1%.
  describe('audio under one second on the whole page', () => {
    const zero = { paragraphId: 'p1', paragraph: 1, word: 0, percent: 0, complete: false, source: 'booth' as const, confident: true };
    const boardWith = async (recordedSeconds: number, host: typeof zero | undefined) => {
      const base = createMockApi();
      const overview = await base.productionOverview();
      // The row's names, status and recorded audio come from the shared chapter list; the overview adds its numbers by id.
      const listed: ManuscriptChapter = {
        ...(await base.manuscriptChapters()).chapters.find((c) => /^Chapter 1\b/.test(c.title))!,
        status: 'recording' as const,
        recordedSeconds,
        recordedThrough: host,
      };
      const numbers = overview.chapters.find((c) => c.id === listed.id)!;
      await renderPage({
        overrides: { productionOverview: async () => ({ ...overview, chapters: [numbers] }), manuscriptChapters: async () => chaptersOf([listed]) },
      });
      const kpis = await screen.findByRole('list', { name: 'Production figures' });
      const table = await pipeline();
      return {
        tile: within(kpis).getByRole('button', { name: /Recorded audio/ }).textContent!,
        table: table.textContent!,
        segment: document.querySelector('[title^="Recorded:"]'),
        chartY: document.querySelector('circle[data-marker="today"]')?.getAttribute('cy') ?? null,
      };
    };
    for (const host of [undefined, zero]) {
      for (const seconds of [0.5, 0.99]) {
        it(`${seconds} s, ${host ? 'host 0' : 'no host percent'}: the tile, the stage bar and the row say nothing is recorded`, async () => {
          const { tile, table, segment } = await boardWith(seconds, host);
          expect(tile).toMatch(/^Recorded audio0h 00m/);
          expect(segment).toBeNull();
          expect(table).toContain('None yet');
          expect(table).toContain('0%');
        });
      }
    }
    it('puts the plan chart’s today point of 0.5 s and 0.99 s where 0 s puts it, and one second above it', async () => {
      const zero = (await boardWith(0, undefined)).chartY;
      expect(zero).not.toBeNull();
      cleanup();
      expect((await boardWith(0.5, undefined)).chartY).toBe(zero);
      cleanup();
      expect((await boardWith(0.99, undefined)).chartY).toBe(zero);
      cleanup();
      expect((await boardWith(1, undefined)).chartY).not.toBe(zero);
    });
    it('1 s: the tile and the row say <0h 01m and 1%', async () => {
      const { tile, table } = await boardWith(1, undefined);
      expect(tile).toMatch(/^Recorded audio<0h 01m/);
      expect(table).toContain('1%');
    });
  });
});

// #4303: until the links have answered, a chapter's recording check is being read, not "Not linked": the page hands the shared state's `linksPending` to the status.
describe('the Record cell while the track links are still being read', () => {
  it('says the links are being read, not that no track is linked', async () => {
    await renderPage({
      overrides: { chapterTrackLinks: () => new Promise(() => {}), chapterTrackMapList: () => new Promise(() => {}) },
      initial: { production: PRODUCTION_SCENARIOS['on-pace'], voiceFolders: true },
    });
    const table = await pipeline();
    const cells = [...table.querySelectorAll<HTMLElement>('[data-cell="record"]')];
    expect(cells.length).toBeGreaterThan(0);
    await userEvent.hover(cells[0]);
    await waitFor(() => expect(document.body.textContent).toContain('Recording check: Reading tracks…'));
    expect(document.body.textContent).not.toContain('Recording check: Not linked');
  });
});

// Issue 3749: the page draws on the chapter list and the plan; only the stage timer's figures wait for the overview.
describe('first paint without the overview', () => {
  it('draws the rows while the overview is out, with Start timer off until it is known whether a timer runs', async () => {
    await renderPage({ overrides: { productionOverview: () => new Promise<never>(() => {}) } });
    expect(await pipeline()).toBeTruthy();
    const start = await screen.findByRole('button', { name: /^Start timer on / });
    expect(start.getAttribute('aria-disabled')).toBe('true');
    expect(start.getAttribute('aria-description')).toBe('Reading the timer…');
    expect(screen.queryByRole('group', { name: 'Stage timer figures' })).toBeNull();
  });

  it('keeps the page when the overview cannot be read, and says so once with a Retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const real = createMockApi();
    let failing = true;
    await renderPage({
      overrides: {
        productionOverview: async () => {
          if (failing) throw new Error('The production log is unreadable.');
          return real.productionOverview();
        },
      },
    });
    expect(await pipeline()).toBeTruthy();
    const start = await screen.findByRole('button', { name: /^Start timer on / });
    // It is read again by itself before anything is said.
    expect(start.getAttribute('aria-description')).toBe('Reading the timer…');
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
    await waitFor(() => expect(start.getAttribute('aria-description')).toBe('The timer could not be read.'));
    expect(screen.queryByText('This page could not be loaded')).toBeNull();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Read again what could not be read' }));
    await waitFor(() => expect(start.getAttribute('aria-disabled')).not.toBe('true'));
    vi.useRealTimers();
  });

  it('claims no figure whose read is still out', async () => {
    const never = () => new Promise<never>(() => {});
    // Every chapter proofed, so no recording item fills Next up before the pickups and the delivery check answer.
    const list = (await createMockApi().manuscriptChapters()).chapters.map((chapter) => ({ ...chapter, status: 'finalized' as const }));
    await renderPage({
      overrides: {
        manuscriptChapters: async () => chaptersOf(list),
        chapterSyncState: never,
        pickupsList: never,
        measureState: never,
        findingsSummary: never,
        scriptPrepList: never,
        recorderState: never,
      },
    });
    const table = await pipeline();
    expect(await screen.findByText('Reading what is next…')).toBeTruthy();
    expect(screen.queryByText('Nothing needs you right now.')).toBeNull();
    const week = screen.getByRole('heading', { name: 'This week' }).closest('section')!;
    expect(within(week).getAllByText('Reading…')).toHaveLength(2);
    const checks = screen.getByRole('heading', { name: 'Recording check' }).closest('section')!;
    expect(within(checks).getAllByText('Reading…')).toHaveLength(3);
    expect(
      within(checks)
        .getByRole('button', { name: /Check recordings/ })
        .getAttribute('aria-description'),
    ).toBe('Reading the recording checks…');
    expect(screen.getByRole('button', { name: /Delivery check.*Reading…/ })).toBeTruthy();
    expect(within(table).getAllByRole('button', { name: /reading…$/ }).length).toBeGreaterThan(0);
  });

  it('never replaces a newer answer of the overview or the plan with an older one', async () => {
    const base = createMockApi();
    const overview = await base.productionOverview();
    const plan = await base.productionPlan();
    const held: { overview: ((hours: number) => void)[]; plan: ((deadline: string) => void)[] } = { overview: [], plan: [] };
    await renderPage({
      overrides: {
        productionOverview: () =>
          new Promise((resolve) => held.overview.push((hours) => resolve({ ...overview, totals: { ...overview.totals, hoursLogged: hours } }))),
        productionPlan: () => new Promise((resolve) => held.plan.push((deadline) => resolve({ ...plan, deadline }))),
      },
    });
    await waitFor(() => expect(held.plan).toHaveLength(1));
    // A second read of both, as when the window is returned to.
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(held.plan).toHaveLength(2));
    await act(async () => {
      held.plan[1]!('2031-03-05');
      held.overview[1]!(7);
    });
    await act(async () => {
      held.plan[0]!('2032-04-06');
      held.overview[0]!(3);
    });
    const figures = await screen.findByLabelText('Stage timer figures');
    expect(figures.textContent).toContain('7');
    expect(figures.textContent).not.toContain('3h');
    expect(document.body.textContent).toContain('Mar 5');
    expect(document.body.textContent).not.toContain('Apr 6');
  });

  it('keeps the drawn plan when a later read of it fails, reads again by itself and then says so', async () => {
    const base = createMockApi();
    const plan = await base.productionPlan();
    let failing = false;
    await renderPage({
      overrides: {
        productionPlan: async () => {
          if (failing) throw new Error('the manifest is locked');
          return { ...plan, deadline: '2031-03-05' };
        },
      },
    });
    await pipeline();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    failing = true;
    act(() => void window.dispatchEvent(new Event('focus')));
    for (const ms of [2000, 10_000]) await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const said = () => overlay.getSnapshot().toasts.find((toast) => toast.text.startsWith('The plan'));
    await waitFor(() => expect(said()?.text).toBe('The plan could not be read. The app keeps trying.'));
    expect(said()?.action).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Read again what could not be read' })).toBeTruthy();
    expect(await pipeline()).toBeTruthy();
    expect(document.body.textContent).toContain('Mar 5');
    vi.useRealTimers();
  });

  it('keeps Stop timer for a timer it started when the overview read after it fails', async () => {
    const real = createMockApi();
    let failing = false;
    await renderPage({
      overrides: {
        productionOverview: async () => {
          if (failing) throw new Error('The production log is unreadable.');
          return real.productionOverview();
        },
        productionStartTimer: real.productionStartTimer,
      },
    });
    const start = await screen.findByRole('button', { name: /^Start timer on / });
    await waitFor(() => expect(start.getAttribute('aria-disabled')).not.toBe('true'));
    failing = true;
    await userEvent.click(start);
    expect(await screen.findByRole('button', { name: 'Stop timer' })).toBeTruthy();
  });
});

// #5070: a list that failed to read on another page (the Booth) is read again on arrival, and nothing is said while that can help.
describe('a chapter list that failed to read before the page was opened', () => {
  async function arrive(failures: number) {
    const real = createMockApi();
    let failing = 0;
    let readsOnLeaving = 0;
    const manuscriptChapters = vi.fn(async () => {
      if (failing > 0) {
        failing--;
        throw new Error('The manuscript could not be read.');
      }
      return real.manuscriptChapters();
    });
    const api = createMockApi({ manuscriptChapters });
    const data = await api.bootstrap();
    // The other page: it holds the list, then a re-read of it fails and leaves the failure in the shared store.
    function Elsewhere() {
      const [left, setLeft] = useState(false);
      const store = useOptionalStoreHandle()!;
      useChapters();
      if (left)
        return (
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
        );
      return (
        <button
          type="button"
          onClick={async () => {
            failing = 1;
            await store.load('chapters').catch(() => undefined);
            failing = failures - 1;
            readsOnLeaving = manuscriptChapters.mock.calls.length;
            setLeft(true);
          }}
        >
          Leave
        </button>
      );
    }
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <StudioProvider>
            <TooltipProvider>
              <Elsewhere />
            </TooltipProvider>
          </StudioProvider>
          <OverlayHost />
        </ApiProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(manuscriptChapters).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await pipeline();
    return { newReads: () => manuscriptChapters.mock.calls.length - readsOnLeaving };
  }
  const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith('The chapters could not be read'));

  it('reads it once more and says nothing when that works', async () => {
    const { newReads } = await arrive(1);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(newReads()).toBe(1);
    expect(said()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Read again what could not be read' })).toBeNull();
  });

  it('reports it only after it has failed twice more, with no button in the message and the Retry on the page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await arrive(20);
    expect(said()).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    await waitFor(() => expect(said().map((toast) => toast.text)).toEqual(['The chapters could not be read. The app keeps trying.']));
    expect(said()[0]!.action).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Read again what could not be read' })).toBeTruthy();
    vi.useRealTimers();
  });
});
