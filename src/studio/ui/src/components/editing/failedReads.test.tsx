// @vitest-environment jsdom
// Issue #4045, the review round: a read that failed is never shown as "none", its message begins with what failed, what stays off has a way
// to be read again, and a Retry that answers leaves the keyboard on what came in.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { DAW_SETUPS } from '../../fixtures/daw';
import { overlay } from '../../overlay/overlayService';
import { createMockDawClient } from '../../ports/daw';
import { PortOverrides } from '../../ports/usePort';
import { createJournal } from '../../studio/journal/createJournal';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import { BackupsTab } from './backups/BackupsTab';
import { CleanupTab } from './cleanup/CleanupTab';
import { FINDINGS } from './cleanup/cleanupFixtures';
import { countSuffix } from './drawer/drawerTabs';
import { EditingCheckPanel } from './EditingCheckPanel';
import { AddEffect } from './effects/AddEffect';
import { CoverageStrip } from './effects/CoverageStrip';
import { useFxCap } from './effects/useFxCap';
import { useFxFavourites } from './effects/useFxFavourites';

let toast: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  toast = vi.spyOn(overlay, 'toast');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id));
});

/** The app's own two reads again (2 s, then 10 s), after which a failure is said. */
const readTwiceMore = async () => {
  for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
};
const said = (text: string) => toast.mock.calls.filter((call: unknown[]) => call[0] === text);

describe('the effect cap and the favourites, unread for one reason', () => {
  function Effects() {
    const cap = useFxCap();
    const favourites = useFxFavourites();
    return (
      <>
        <CoverageStrip
          effects={[]}
          cuts={[]}
          total={100}
          selectedId={null}
          onSelect={() => {}}
          cap={cap.ready ? cap.cap : null}
          onCapChange={cap.ready ? cap.setCap : undefined}
          capError={cap.error}
          onRetryCap={cap.retry}
        />
        <AddEffect
          hasSelection={false}
          reason=""
          impact={null}
          list={{ source: 'Your FX chains', choices: [{ id: 'Warm', name: 'Warm' }] }}
          favourites={favourites}
          onAdd={() => {}}
        />
      </>
    );
  }

  it('says each, shows no judgement of an unread cap, and reads each again by its own button', async () => {
    let fail = true;
    const real = createMockApi();
    render(
      <ApiProvider
        api={{
          ...real,
          settingsForScope: async (scope) => {
            if (fail) throw new Error('the file is locked');
            return real.settingsForScope(scope);
          },
        }}
      >
        <TooltipProvider>
          <Effects />
        </TooltipProvider>
      </ApiProvider>,
    );
    await act(async () => {});
    await readTwiceMore();
    // Both in the one message, which has no button.
    const both = said('The effect cap and the favourite effects could not be read. The app keeps trying.');
    expect(both.length).toBeGreaterThan(0);
    expect(both[0]![1]).not.toHaveProperty('action');
    const box = () => screen.getByRole('textbox') as HTMLInputElement;
    expect(box().value).toBe('');
    expect(screen.queryByText('Within the cap')).toBeNull();

    const again = screen.getByRole('button', { name: 'Retry' });
    again.focus();
    fireEvent.click(again);
    await act(async () => {});
    expect(document.activeElement).toBe(again);

    fail = false;
    fireEvent.click(again);
    const star = () => screen.getByRole('button', { name: 'Favourite Warm' });
    await waitFor(() => expect(document.activeElement).toBe(star()));
    expect(star().getAttribute('aria-disabled')).toBeNull();

    const cap = screen.getByRole('button', { name: 'Read the cap again' });
    cap.focus();
    fireEvent.click(cap);
    await waitFor(() => expect(box().value).toBe('10'));
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(screen.getByText('Within the cap')).toBeTruthy();
  });
});

describe('the Clean up tab, after a Retry that works', () => {
  async function retried(findings: typeof FINDINGS) {
    let fail = true;
    const real = createMockApi();
    render(
      <ApiProvider
        api={{
          ...real,
          findingsList: async () => {
            if (fail) throw new Error('the file is locked');
            return { findings, total: findings.length };
          },
          editingCandidates: async () => [],
        }}
      >
        <main tabIndex={-1}>
          <aside id="drawer">
            <button type="button" role="tab" aria-selected="true">
              Clean up
            </button>
            <CleanupTab chapterId="5" journal={createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' })} />
          </aside>
        </main>
      </ApiProvider>,
    );
    const retry = await screen.findByRole('button', { name: 'Retry' });
    retry.focus();
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    await act(async () => {});
  }

  it('gives the keyboard to the first control of the list that came in', async () => {
    await retried(FINDINGS);
    // The list's first control: the box that takes every row.
    expect(document.activeElement).toBe(screen.getAllByRole('checkbox')[0]);
  });

  it('gives it to the drawer when the list has no control', async () => {
    await retried([]);
    expect(document.activeElement).toBe(screen.getByRole('tab'));
  });
});

describe('the Clean up tab’s findings that cannot be read', () => {
  it('are read again by the app, and said with no button', async () => {
    let fail = true;
    const real = createMockApi();
    render(
      <ApiProvider
        api={{
          ...real,
          findingsList: async () => {
            if (fail) throw new Error('the file is locked');
            return { findings: FINDINGS, total: FINDINGS.length };
          },
          editingCandidates: async () => [],
        }}
      >
        <CleanupTab chapterId="5" journal={createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' })} />
      </ApiProvider>,
    );
    await act(async () => {});
    await readTwiceMore();
    expect(said('The findings could not be read. The app keeps trying. Reason: the file is locked')[0]![1]).not.toHaveProperty('action');
    fail = false;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0));
  });
});

describe('the backups table that could not be read', () => {
  it('is never “No backups yet”, and Retry brings the list', async () => {
    let fail = true;
    const mock = createMockDawClient(DAW_SETUPS.audacity);
    const daw = {
      ...mock,
      backups: async () => {
        if (fail) throw new Error('the DAW did not answer');
        return mock.backups();
      },
    };
    render(
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw }}>
          <TooltipProvider>
            <BackupsTab chapterId="c1" chapterName="One" total={60} journal={createJournal({ dawName: () => 'Audacity', dawLastAction: async () => 'this' })} />
          </TooltipProvider>
        </PortOverrides>
      </ApiProvider>,
    );
    expect(await screen.findByText('The backups could not be read.')).toBeTruthy();
    expect(screen.queryByText('No backups yet.')).toBeNull();
    await readTwiceMore();
    expect(said('The backups could not be read. The app keeps trying. Reason: the DAW did not answer')[0]![1]).not.toHaveProperty('action');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('The backups could not be read.')).toBeNull());
    expect(screen.getByText('No backups yet.')).toBeTruthy();
  });

  it('gives its tab no count, not a count of none', () => {
    expect(countSuffix('backups', null)).toBe('');
    expect(countSuffix('backups', 0)).toBe('· 0');
  });
});

describe('the Editing check’s progress while a check runs', () => {
  it('is said at once when it cannot be read', async () => {
    const real = createMockApi();
    let reads = 0;
    render(
      <MemoryRouter>
        <ApiProvider
          api={{
            ...real,
            editingState: async () => {
              reads += 1;
              if (reads > 1) throw new Error('the record is locked');
              return {
                runId: 'run',
                chapterId: WIRE_CHAPTERS[6]!.id,
                phase: 'running',
                percent: 10,
                message: 'Checking',
                itemsDone: 0,
                itemsTotal: 2,
                cacheHits: 0,
                decoded: 0,
                failed: 0,
              };
            },
          }}
        >
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <TooltipProvider>
              <EditingCheckPanel chapter={WIRE_CHAPTERS[6]!} notify={vi.fn()} close={() => {}} />
            </TooltipProvider>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    await act(async () => {});
    await act(() => vi.advanceTimersByTimeAsync(600));
    const sentence = "Can't tell how the check is going. The app keeps trying. Reason: the record is locked";
    expect(said(sentence)).toHaveLength(1);
  });
});

describe('the Editing check’s own reads', () => {
  const panel = (api: ReturnType<typeof createMockApi>) =>
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <TooltipProvider>
              <EditingCheckPanel chapter={WIRE_CHAPTERS[6]!} notify={vi.fn()} close={() => {}} />
            </TooltipProvider>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );

  it.each([
    ['editingState', 'The editing check’s progress could not be read. The app keeps trying. Reason: the record is locked'],
    ['editingSourceChoice', 'The source choice could not be read. The app keeps trying. Reason: the record is locked'],
  ] as const)('a failed %s is read again by the app, and said with no button', async (read, sentence) => {
    let fail = true;
    const real = createMockApi();
    const asked = vi.fn();
    panel({
      ...real,
      [read]: async (chapterId: string) => {
        asked();
        if (fail) throw new Error('the record is locked');
        return (real[read] as (id: string) => Promise<unknown>)(chapterId);
      },
    });
    await act(async () => {});
    await readTwiceMore();
    expect(said(sentence)[0]![1]).not.toHaveProperty('action');
    // While the saved source choice is not read, no chip looks chosen: the check uses the saved one.
    const chosen = () => screen.queryByRole('button', { name: /^(Track items|Rendered file)$/, pressed: true });
    if (read === 'editingSourceChoice') expect(chosen()).toBeNull();
    fail = false;
    const before = asked.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(asked.mock.calls.length).toBe(before + 1);
  });
});

// The stars stay off only while the favourites have never been read: then a star would save over the list.
describe('the favourites’ way to be read again', () => {
  it('is there while they were never read, and not after one read of them', async () => {
    let fail = false;
    const real = createMockApi();
    const failed = vi.fn();
    const api = {
      ...real,
      settingsForScope: async (scope: Parameters<typeof real.settingsForScope>[0]) => {
        if (fail) failed();
        if (fail) throw new Error('the file is locked');
        return real.settingsForScope(scope);
      },
    };
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const read = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(read.result.current.ready).toBe(true));
    fail = true;
    // A save reads the list back, and that read fails.
    act(() => read.result.current.toggle('Warm'));
    await waitFor(() => expect(failed).toHaveBeenCalled());
    await act(async () => {});
    // A failed read is not the list's error: the app says it, and reads again.
    expect(read.result.current.error).toBe('');
    expect(read.result.current.retry).toBeUndefined();

    const unread = renderHook(() => useFxFavourites(), { wrapper });
    await waitFor(() => expect(unread.result.current.retry).toBeDefined());
  });
});

// The first read's line is in the same place while it is out, so a failure moves nothing below it.
describe('the Clean up tab’s first read', () => {
  it('holds one line while it is out, with no list that claims there is nothing', async () => {
    const real = createMockApi();
    render(
      <ApiProvider api={{ ...real, findingsList: () => new Promise<never>(() => {}) }}>
        <CleanupTab chapterId="5" journal={createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' })} />
      </ApiProvider>,
    );
    expect(screen.getByText('Reading the findings…')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('a chapter with no track, once its link dialog is closed', () => {
  it('says why it was not checked, and claims no results', async () => {
    const real = createMockApi();
    render(
      <MemoryRouter>
        <ApiProvider
          api={{
            ...real,
            editingStart: async () => ({ status: 'refused', reason: 'unmapped', message: 'this chapter is not linked to a REAPER track' }),
          }}
        >
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <TooltipProvider>
              <EditingCheckPanel chapter={WIRE_CHAPTERS[6]!} notify={vi.fn()} close={() => {}} />
            </TooltipProvider>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const check = await screen.findByRole('button', { name: /^Check (editing|again)$/ });
    fireEvent.click(check);
    await screen.findByRole('dialog', { name: 'This chapter can’t be checked yet' });
    fireEvent.click(screen.getByRole('button', { name: 'Close', hidden: false }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'This chapter can’t be checked yet' })).toBeNull());
    expect(screen.getByText('This chapter is not linked to a REAPER track.')).toBeTruthy();
    expect(screen.queryByText('No candidates from the last scan.')).toBeNull();
    // Check editing is the way back to the dialog.
    fireEvent.click(check);
    expect(await screen.findByRole('dialog', { name: 'This chapter can’t be checked yet' })).toBeTruthy();
  });
});
