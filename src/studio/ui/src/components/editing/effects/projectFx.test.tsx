// @vitest-environment jsdom
import userEvent from '@testing-library/user-event';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { overlay } from '../../../overlay/overlayService';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { WorkspaceProjectFxResult } from '../../../api/contracts/workspace';
import { createMockApi } from '../../../api/mockApi';
import { howToAdd, NO_PROJECT_FX, ProjectFx, projectFxRows, READING_PROJECT_FX } from './ProjectFx';
import { useProjectFx } from './useProjectFx';

// #2251 item 36: the Effects tab lists the FX on the linked DAW's tracks and master track, so a narrator whose REAPER is full of
// plug-ins no longer sees an empty tab.

const CHAIN: WorkspaceProjectFxResult = {
  tracks: [
    {
      trackGuid: '{T1}',
      name: 'Chapter One',
      fx: [
        { name: 'ReaEQ (Cockos)', enabled: true },
        { name: 'ReaComp (Cockos)', enabled: false },
      ],
    },
    { trackGuid: '{T2}', name: '', fx: [] },
  ],
  master: [{ name: 'ReaLimit (Cockos)', enabled: true }],
  total: 3,
};

function Harness() {
  return <ProjectFx state={useProjectFx()} dawName="REAPER" />;
}

const mount = (answer: () => Promise<WorkspaceProjectFxResult>, over: Partial<ReturnType<typeof createMockApi>> = {}) => {
  const api = { ...createMockApi(), ...over, workspaceProjectFx: answer };
  return render(
    <ApiProvider api={api}>
      <Harness />
    </ApiProvider>,
  );
};

const section = () => screen.getByRole('region', { name: 'FX in REAPER' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('projectFxRows', () => {
  it('lists each track in the DAW order and then the master, and names an unnamed track', () => {
    expect(projectFxRows(CHAIN).map((row) => `${row.where}/${row.slot.name}`)).toEqual([
      'Chapter One/ReaEQ (Cockos)',
      'Chapter One/ReaComp (Cockos)',
      'Master/ReaLimit (Cockos)',
    ]);
    expect(projectFxRows({ ...CHAIN, tracks: [{ trackGuid: '{T2}', name: '', fx: [{ name: 'ReaFir', enabled: true }] }] })[0].where).toBe('Unnamed track');
  });
});

describe('the FX in the DAW now', () => {
  it('lists every plug-in with where it sits and whether it is on, and says how to add one to words', async () => {
    mount(async () => CHAIN);
    await waitFor(() => expect(within(section()).getByText('ReaEQ (Cockos)')).toBeTruthy());
    const rows = within(section()).getAllByRole('row');
    expect(rows).toHaveLength(4); // the header and three plug-ins
    expect(within(rows[1]).getByText('Chapter One')).toBeTruthy();
    expect(within(rows[2]).getByText('Off')).toBeTruthy();
    expect(within(rows[3]).getByText('Master')).toBeTruthy();
    // The how-to is behind a "?", not drawn under the table.
    expect(within(section()).queryByText(howToAdd('REAPER'))).toBeNull();
    await userEvent.setup().click(within(section()).getByRole('button', { name: 'How to add an effect to words' }));
    expect(await screen.findByText(howToAdd('REAPER'))).toBeTruthy();
    expect(within(section()).getByText(/Read from REAPER at/)).toBeTruthy();
  });
  it('says the project has none when the DAW answers an empty chain', async () => {
    mount(async () => ({ tracks: [], master: [], total: 0 }));
    await waitFor(() => expect(within(section()).getByText(`REAPER ${NO_PROJECT_FX}`)).toBeTruthy());
  });
  it('says what failed and shows no list when the DAW cannot be read', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    mount(async () => {
      throw new Error('REAPER is not connected to this app');
    });
    await waitFor(() => expect(within(section()).getByText('The FX in REAPER could not be read.')).toBeTruthy());
    expect(within(section()).queryByRole('alert')).toBeNull();
    expect(within(section()).queryByRole('table')).toBeNull();
    const said = () => toast.mock.calls.filter(([text]) => String(text).startsWith('The FX in REAPER could not be read. The app keeps trying.'));
    expect(said()).toHaveLength(0);
    // A Check again that fails is said at once, with no button, and the next one is answered again.
    fireEvent.click(within(section()).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(said()).toHaveLength(1));
    expect(said()[0]![1]).not.toHaveProperty('action');
    fireEvent.click(within(section()).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(said().length).toBeGreaterThan(1));
    toast.mockRestore();
  });
  it('leaves a DAW that is not answering to the DAW’s own message, until Check again asks', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const toast = vi.spyOn(overlay, 'toast');
    const api = createMockApi();
    mount(
      async () => {
        throw new Error('REAPER is not connected to this app');
      },
      { dawCapabilities: async () => ({ ...(await api.dawCapabilities()), reachable: false }) },
    );
    await waitFor(() => expect(within(section()).getByText('The FX in REAPER could not be read.')).toBeTruthy());
    const said = () => toast.mock.calls.filter(([text]) => String(text).startsWith('The FX in REAPER could not be read. The app keeps trying.'));
    await act(async () => {});
    // Not after the app's own reads either.
    for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
    expect(said()).toHaveLength(0);
    fireEvent.click(within(section()).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(said().length).toBeGreaterThan(0));
    toast.mockRestore();
    vi.useRealTimers();
  });
  it('reads again on Check again and when the window is focused', async () => {
    let reads = 0;
    mount(async () => {
      reads += 1;
      return CHAIN;
    });
    await waitFor(() => expect(reads).toBe(1));
    fireEvent.click(within(section()).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(reads).toBe(2));
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(reads).toBe(3));
  });
  it('says it is reading before the DAW answers', async () => {
    let answer: (chain: WorkspaceProjectFxResult) => void = () => {};
    mount(() => new Promise<WorkspaceProjectFxResult>((resolve) => (answer = resolve)));
    expect(within(section()).getByText(READING_PROJECT_FX)).toBeTruthy();
    await act(async () => {
      await Promise.resolve(); // the session's read has reached the host
      answer(CHAIN);
    });
    await waitFor(() => expect(within(section()).queryByText(READING_PROJECT_FX)).toBeNull());
  });
});
