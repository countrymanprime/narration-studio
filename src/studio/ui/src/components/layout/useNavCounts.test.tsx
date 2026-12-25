// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { ManuscriptChapter, MeasureFileResult, MeasureJob, NarrationApi as Api } from '../../types';
import { MIXED } from '../pickups/list/pickupFixtures';
import { openPickups } from '../pickups/list/pickupRows';
import { openPickupsBeyondNotes, proofProgress } from '../proof/proof.selectors';
import { announcePickupListChanged } from '../pickups/pickupListChanged';
import { StudioProvider, useJournal, useStoreHandle } from '../../studio/StudioProvider';
import { useNavCounts } from './useNavCounts';
import { useOpenPickups } from '../pickups/useOpenPickups';
import { chaptersOf } from '../../api/chaptersOf';

const wrap = (api: Api) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <ApiProvider api={api}>{children}</ApiProvider>;
  };

describe('useNavCounts (rail badges, N-B61)', () => {
  it('reads the notes still open (not cleared, not just unreviewed), the open lines of the pickup list and the chapters failing a delivery check, and no Story Bible count', async () => {
    const base = createMockApi({}, {});
    const api: Api = {
      ...base,
      findingsSummary: async () => ({ ...(await base.findingsSummary()), unreviewed: 3, total: 20, decided: 17, cleared: 6 }),
      pickupsOpenCount: async () => ({ open: openPickups(MIXED).length }),
    };
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(api) });
    // The Proof page draws "Open" as the notes still open (total less cleared) and "Pickups" as its own chip; the rail's badge is the first figure only,
    // so it never counts pickups the page does not show as open notes (issue 2629).
    const proofPageOpen = proofProgress({ total: 20, decided: 17, cleared: 6 }, 0).open;
    expect(proofPageOpen).toBe(14);
    expect(openPickupsBeyondNotes(MIXED)).toBeGreaterThan(0);
    await waitFor(() => expect(result.current).toEqual({ proof: proofPageOpen, pickups: openPickups(MIXED).length, master: 0 }));
  });

  it('reads the pickups count and the list other pages count again after an Undo through the journal, as Ctrl+Z and History do', async () => {
    let open = 1;
    const api: Api = {
      ...createMockApi({}, {}),
      pickupsOpenCount: async () => ({ open }),
      pickupsList: async () => ({ pickups: openPickups(MIXED).slice(0, open), leftOut: [] }),
    };
    const studio = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider>{children}</StudioProvider>
      </ApiProvider>
    );
    const { result } = renderHook(() => ({ counts: useNavCounts('/'), listed: useOpenPickups(), journal: useJournal() }), { wrapper: studio });
    await waitFor(() => expect(result.current.counts.pickups).toBe(1));

    const step = async (next: number) => {
      open = next;
      return { ok: true as const, value: null };
    };
    await act(async () => {
      await result.current.journal.act<null>({ label: 'Added a pickup', touches: ['pickups'], run: () => step(2), undo: () => step(1) });
    });
    await waitFor(() => expect(result.current.counts.pickups).toBe(2));
    await waitFor(() => expect(result.current.listed).toHaveLength(2));
    await act(async () => {
      await result.current.journal.undoLast();
    });
    await waitFor(() => expect(result.current.counts.pickups).toBe(1));
    await waitFor(() => expect(result.current.listed).toHaveLength(1));
  });

  it('keeps the newer counts when a read started before the Undo answers last', async () => {
    const base = createMockApi({}, {});
    let open = 2;
    let slow = false;
    const late: (() => void)[] = [];
    // Answers with the value at the moment of the call, at once or (while `slow`) only when released.
    const held = <T,>(value: T) => (slow ? new Promise<T>((resolve) => late.push(() => resolve(value))) : Promise.resolve(value));
    const api: Api = {
      ...base,
      pickupsOpenCount: () => held({ open }),
      pickupsList: () => held({ pickups: openPickups(MIXED).slice(0, open), leftOut: [] }),
      findingsSummary: async () => held({ ...(await base.findingsSummary()), total: open, cleared: 0 }),
    };
    const studio = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider>{children}</StudioProvider>
      </ApiProvider>
    );
    const { result } = renderHook(() => ({ counts: useNavCounts('/'), listed: useOpenPickups(), journal: useJournal() }), { wrapper: studio });
    await waitFor(() => expect(result.current.counts.pickups).toBe(2));
    await act(async () => {
      await result.current.journal.act<null>({
        label: 'Added a pickup',
        touches: ['pickups'],
        run: async () => ({ ok: true, value: null }),
        // The journal has already told its subscribers the Undo started: those reads are slow, the ones after it are quick.
        undo: async () => {
          slow = false;
          open = 1;
          return { ok: true, value: null };
        },
      });
    });
    slow = true;
    await act(async () => {
      await result.current.journal.undoLast();
    });
    await waitFor(() => expect(result.current.counts.pickups).toBe(1));
    expect(late.length).toBeGreaterThan(0);
    await act(async () => late.forEach((release) => release()));
    expect(result.current.counts).toMatchObject({ pickups: 1, proof: 1 });
    expect(result.current.listed).toHaveLength(1);
  });

  it('leaves a count out when its call fails, rather than drawing a made-up number', async () => {
    const base = createMockApi({}, {});
    const api: Api = {
      ...base,
      findingsSummary: async () => ({ ...(await base.findingsSummary()), unreviewed: 2, total: 5, decided: 3, cleared: 3 }),
      pickupsOpenCount: async () => {
        throw new Error('no reaper');
      },
    };
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.proof).toBe(2));
    expect(result.current.pickups).toBeUndefined();
  });

  it('draws no Proof badge when the summary call fails', async () => {
    const base = createMockApi({}, {});
    const api: Api = {
      ...base,
      findingsSummary: async () => {
        throw new Error('no project');
      },
    };
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.pickups).toBeDefined());
    expect(result.current.proof).toBeUndefined();
  });

  it('reads both counts again when Proof announces a saved decision, without a page move', async () => {
    const api = createMockApi({}, {});
    const { findings } = await api.findingsList({});
    // A note whose fix is a pickup, not an edit: the mock host lists only those (mockHost/pickupsFromProof.test.ts).
    const edit = new Set(['duplicate_read', 'take_comparison', 'pacing', 'audio_quality', 'silence_cleanup', 'level_consistency', 'delivery_qc']);
    const note = findings.find((finding) => finding.manuscript?.chapter_id && !edit.has(finding.category) && finding.evidence?.kind !== 'EXTRA');
    if (!note) throw new Error('the fixtures have no pickup note');
    const { result } = renderHook(() => useNavCounts('/proof'), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.pickups).toBeDefined());
    const before = result.current;

    await api.findingsReview({ id: note.id, evidenceVersion: note.evidence_version ?? '', status: 'accepted', note: '' });
    expect(result.current).toEqual(before);
    act(() => announcePickupListChanged());
    await waitFor(() => expect(result.current.pickups).toBe((before.pickups ?? 0) + 1));
  });
});

const chapter = (id: string, index: number, title: string) => ({ id, index, title }) as ManuscriptChapter;
const file = (name: string, status: 'met' | 'not_met'): MeasureFileResult =>
  ({
    name,
    path: `C:\\book\\${name}`,
    status: 'measured',
    report: null,
    fingerprint: null,
    findings: [],
    rules: [{ ruleId: 'r', status }],
  }) as unknown as MeasureFileResult;

describe('useNavCounts: Master & QC', () => {
  const base = createMockApi({}, {});
  const withMeasurement = (files: MeasureFileResult[], chapters: ManuscriptChapter[]): Api => ({
    ...base,
    measureState: async () => ({ phase: 'success', files }) as unknown as MeasureJob,
    manuscriptChapters: async () => chaptersOf(chapters),
  });

  it('counts the chapters whose measured file fails a check; a passing, an unmeasured and a file-less chapter add nothing', async () => {
    const api = withMeasurement(
      [file('One.wav', 'not_met'), file('Two.wav', 'met'), file('Three.wav', 'not_met')],
      [chapter('c1', 0, 'One'), chapter('c2', 1, 'Two'), chapter('c3', 2, 'Three'), chapter('c4', 3, 'Four')],
    );
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.master).toBe(2));
  });

  it('follows the chapter list every page shares: a re-split moves the badge with no page move and no read of its own (#3658)', async () => {
    // The store checks the list against the wire schema, so these are whole chapters.
    const whole = (c: ManuscriptChapter) => ({ ...c, wordCount: 10, status: 'not_started' }) as ManuscriptChapter;
    let list = [whole(chapter('c1', 0, 'One')), whole(chapter('c2', 1, 'Two'))];
    const api = { ...withMeasurement([file('One.wav', 'not_met'), file('Two.wav', 'not_met')], list), manuscriptChapters: async () => chaptersOf(list) } as Api;
    const wrapped = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider>{children}</StudioProvider>
      </ApiProvider>
    );
    const { result } = renderHook(() => ({ counts: useNavCounts('/'), store: useStoreHandle() }), { wrapper: wrapped });
    await waitFor(() => expect(result.current.counts.master).toBe(2));
    list = [whole(chapter('c1', 0, 'One'))];
    await act(async () => result.current.store.load('chapters'));
    await waitFor(() => expect(result.current.counts.master).toBe(1));
  });

  it('counts a credits chapter whose file fails like any other chapter, paired by its title', async () => {
    const credits = { id: 'credits-opening', index: -2, title: 'Opening credits', isCredits: true } as ManuscriptChapter;
    const api = withMeasurement([file('Opening credits.wav', 'not_met'), file('One.wav', 'met')], [credits, chapter('c1', 0, 'One')]);
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.master).toBe(1));
  });

  it('counts nothing failing as 0, which draws no badge', async () => {
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(withMeasurement([file('One.wav', 'met')], [chapter('c1', 0, 'One')])) });
    await waitFor(() => expect(result.current.master).toBe(0));
  });

  it('leaves the count out when the measurement cannot be read, rather than drawing a made-up number', async () => {
    const broken: Api = {
      ...base,
      measureState: async () => {
        throw new Error('no measurement');
      },
    };
    const { result } = renderHook(() => useNavCounts('/'), { wrapper: wrap(broken) });
    await waitFor(() => expect(result.current.pickups).toBeDefined());
    expect(result.current.master).toBeUndefined();
  });

  it('reads nothing with no manuscript', async () => {
    const { result } = renderHook(() => useNavCounts('/', false), { wrapper: wrap(withMeasurement([file('One.wav', 'not_met')], [chapter('c1', 0, 'One')])) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toEqual({});
  });
});
