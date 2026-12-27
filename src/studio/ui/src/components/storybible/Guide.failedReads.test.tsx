// @vitest-environment jsdom
// #3850: the Story Bible's reads that say their failure in a message. The message goes after a while; one Retry stays in the entries panel until every
// read of it works, busy while a read is out, with the keyboard kept on it when it fails again.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import type { ExtractionScanJob } from '../../api/contracts/extraction';
import { createMockApi } from '../../api/mockApi';
import { CommandRouter } from '../../input/router';
import { overlay } from '../../overlay/overlayService';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { StudioProvider } from '../../studio/StudioProvider';
import type { NarrationApi } from '../../types';
import { entryFlagged } from './entryList';
import { entryRows, rowName } from './entryTableTestKit';
import { Guide } from './Guide';

afterEach(() => {
  cleanup();
  act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
});

type Read = 'guideEntities' | 'extractionList' | 'extractionSources' | 'extractionScanState' | 'guideTypes' | 'manuscriptChapters';
const READS: { method: Read; says: string }[] = [
  { method: 'guideEntities', says: 'The Story Bible entries could not be read: the file is locked' },
  { method: 'extractionList', says: 'The suggestions could not be read: the file is locked' },
  { method: 'extractionSources', says: 'The names of the suggestions’ sources could not be read: the file is locked' },
  { method: 'extractionScanState', says: 'The state of the scan could not be read: the file is locked' },
];
const RETRY = { name: 'Read again what could not be read' };
const retry = () => screen.findByRole('button', RETRY);
const errors = () =>
  overlay
    .getSnapshot()
    .toasts.filter((toast) => toast.tone === 'error')
    .map((toast) => toast.text);
const toastSaying = (text: string) => overlay.getSnapshot().toasts.find((toast) => toast.text === text)!;
const clearToasts = () => act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));

/** The page over a host whose `methods` work, fail, or wait for the test's word. The entries are read well once first: only a later read of them is a message. */
async function page(methods: Read[], overrides: Partial<NarrationApi> = {}, state?: object) {
  window.localStorage.clear();
  const base = createMockApi();
  const mode = new Map<Read, 'works' | 'fails' | 'held'>(methods.map((method) => [method, method === 'guideEntities' ? 'works' : 'fails']));
  const calls = new Map<Read, number>();
  const out: { method: Read; settle: (how: 'resolve' | 'reject') => void }[] = [];
  const reads = Object.fromEntries(
    methods.map((method) => {
      const real = base[method].bind(base) as (...args: unknown[]) => Promise<unknown>;
      return [
        method,
        (...args: unknown[]) => {
          calls.set(method, (calls.get(method) ?? 0) + 1);
          const refusal = new Error('the file is locked');
          if (mode.get(method) === 'works') return real(...args);
          if (mode.get(method) === 'fails') return Promise.reject(refusal);
          return new Promise((resolve, reject) => out.push({ method, settle: (how) => (how === 'resolve' ? resolve(real(...args)) : reject(refusal)) }));
        },
      ];
    }),
  );
  const ended = new Set<(event: never) => void>();
  const api = createMockApi({
    ...reads,
    subscribeJobEnded: (listener: never) => {
      ended.add(listener);
      return () => ended.delete(listener);
    },
    ...overrides,
  } as unknown as Partial<NarrationApi>);
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/story-bible', state }]}>
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayProvider>
            <CommandRouter>
              <Link to="/story-bible#caterpillar">To the Caterpillar</Link>
              <main tabIndex={-1}>
                <Guide notify={vi.fn()} goToManuscript={vi.fn()} />
              </main>
            </CommandRouter>
          </OverlayProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  if (!state) await waitFor(() => expect(entryRows().length).toBeGreaterThan(0));
  const set = (how: 'works' | 'fails' | 'held', of = methods) => of.forEach((method) => mode.set(method, how));
  const endJob = (kind: string) => act(async () => ended.forEach((listener) => listener({ kind, outcome: 'success' } as never)));
  if (methods.includes('guideEntities')) {
    set('fails', ['guideEntities']);
    await endJob('story_bible');
  }
  return {
    ...view,
    set,
    endJob,
    count: (method: Read) => calls.get(method) ?? 0,
    settle: (how: 'resolve' | 'reject', of = methods) =>
      act(async () => {
        for (const call of out.filter(({ method }) => of.includes(method))) {
          out.splice(out.indexOf(call), 1);
          call.settle(how);
        }
      }),
  };
}

const idOf = (name: string) => entryRows().find((row) => rowName(row) === name)!.dataset.entryId!;

describe.each(READS)('$method that fails', ({ method, says }) => {
  it('is said by name, and its Retry outlasts the message, keeps the keyboard on a second failure and goes when it is read', async () => {
    const host = await page([method]);
    await waitFor(() => expect(errors()).toEqual([says]));
    clearToasts();
    const button = await retry();
    host.set('held');
    const before = host.count(method);
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await userEvent.keyboard('{Enter}');
    expect(host.count(method)).toBe(before + 1);
    await host.settle('reject');
    await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(button);
    expect(errors()).toEqual([says]);

    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await host.settle('resolve');
    await waitFor(() => expect(button.isConnected).toBe(false));
    await waitFor(() => expect(errors()).toEqual([]));
    await waitFor(() => expect(document.activeElement?.closest('tbody')).toBeTruthy());
    expect(screen.getByRole('region', { name: 'Entries' }).contains(document.activeElement)).toBe(true);
  });

  it("the message's Retry and the page's are one read", async () => {
    const host = await page([method]);
    const button = await retry();
    host.set('held');
    const before = host.count(method);
    act(() => toastSaying(says).action!.onAction());
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await userEvent.click(button);
    expect(host.count(method)).toBe(before + 1);
  });

  it('says nothing once the page has gone (another project, another page)', async () => {
    const host = await page([method]);
    host.set('held');
    await userEvent.click(await retry());
    host.unmount();
    expect(errors()).toEqual([]);
    await host.settle('reject');
    expect(errors()).toEqual([]);
  });
});

it('several failed reads share one Retry, and a read that is out swallows no other Retry', async () => {
  const host = await page(['extractionList', 'extractionSources', 'guideTypes', 'manuscriptChapters']);
  const panel = within(screen.getByRole('region', { name: 'Entries' }));
  await waitFor(() => expect(errors()).toHaveLength(2));
  expect(panel.getAllByRole('button', { name: /Retry|Read again/ })).toHaveLength(1);
  const button = await retry();

  host.set('held', ['extractionList']);
  act(() => toastSaying(READS[1]!.says).action!.onAction());
  const before = { list: host.count('extractionList'), sources: host.count('extractionSources'), types: host.count('guideTypes') };
  // The other message's own Retry reads, and so does the page's.
  await act(async () => toastSaying(READS[2]!.says).action!.onAction());
  expect(host.count('extractionSources')).toBe(before.sources + 1);
  host.set('works', ['extractionSources', 'guideTypes', 'manuscriptChapters']);
  await userEvent.click(button);
  await waitFor(() => expect(errors()).toEqual([READS[1]!.says]));
  expect(host.count('extractionList')).toBe(before.list);
  expect(host.count('guideTypes')).toBe(before.types + 1);
  await waitFor(() => expect(panel.queryByText(/Could not read/)).toBeNull());
  // Only the read that is out is left, so now the button is busy.
  expect(button.getAttribute('aria-busy')).toBe('true');
  await host.settle('resolve');
  await waitFor(() => expect(button.isConnected).toBe(false));
});

it('a Retry that hangs is not busy once a newer read has answered, and its late failure says nothing', async () => {
  const host = await page(['extractionList']);
  const button = await retry();
  host.set('held');
  await userEvent.click(button);
  expect(button.getAttribute('aria-busy')).toBe('true');
  host.set('works');
  await host.endJob('extraction_scan');
  await waitFor(() => expect(button.isConnected).toBe(false));
  await host.settle('reject');
  expect(errors()).toEqual([]);
  expect(screen.queryByRole('button', RETRY)).toBeNull();
});

it('a running scan is asked again by itself, so its failed state keeps no Retry on the page', async () => {
  const running: ExtractionScanJob = { ...(await createMockApi().extractionScan(['rules'])), phase: 'running' };
  let fails = false;
  await page([], { extractionScanState: async () => (fails ? Promise.reject(new Error('no answer')) : running) });
  await screen.findByRole('button', { name: 'Cancel scan' });
  fails = true;
  await waitFor(() => expect(errors()).toEqual(['The state of the scan could not be read: no answer']), { timeout: 3000 });
  expect(screen.queryByRole('button', RETRY)).toBeNull();
  fails = false;
  await waitFor(() => expect(errors()).toEqual([]), { timeout: 3000 });
});

it('a filter on suggestions that were not read says so, not that no entries match', async () => {
  // A finished scan's message opens the page on Needs review; no entry here is flagged itself, so only the suggestions could say.
  const host = await page(
    ['extractionList'],
    { guideEntities: async () => (await createMockApi().guideEntities()).filter((row) => !entryFlagged(row)) },
    { show: 'review' },
  );
  expect(await screen.findByText('The suggestions could not be read.')).toBeTruthy();
  expect(screen.queryByText('No entries match.')).toBeNull();
  host.set('works');
  await userEvent.click(await retry());
  await waitFor(() => expect(screen.queryByText('The suggestions could not be read.')).toBeNull());
});

it('no entries, then a read that fails: the table does not say there are none', async () => {
  const host = await page([], {});
  host.unmount();
  let answers = 0;
  const ended = new Set<(event: never) => void>();
  const api = createMockApi({
    guideEntities: async () => (answers++ === 0 ? [] : Promise.reject(new Error('the file is locked'))),
    subscribeJobEnded: (listener) => {
      ended.add(listener as never);
      return () => ended.delete(listener as never);
    },
  });
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayProvider>
            <CommandRouter>
              <Guide notify={vi.fn()} goToManuscript={vi.fn()} />
            </CommandRouter>
          </OverlayProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findByText(/No entries yet/);
  await act(async () => ended.forEach((listener) => listener({ kind: 'story_bible' } as never)));
  expect(await screen.findByText('The Story Bible entries could not be read.')).toBeTruthy();
  expect(screen.queryByText(/No entries yet/)).toBeNull();
});

describe('an entry asked for by a read that failed', () => {
  const heading = (name: string) => screen.queryByRole('heading', { level: 2, name });
  const ask = async (host: Awaited<ReturnType<typeof page>>) => {
    expect(idOf('Caterpillar')).toBe('caterpillar');
    expect(heading('Caterpillar')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'To the Caterpillar' }));
    // Another read, asked for nothing, fails after it.
    await host.endJob('story_bible');
    host.set('works');
  };

  it('opens with the Retry, whichever read failed last', async () => {
    const host = await page(['guideEntities']);
    await ask(host);
    await userEvent.click(await retry());
    await waitFor(() => expect(heading('Caterpillar')).not.toBeNull());
  });

  it('gives way to a row the narrator opened since', async () => {
    const host = await page(['guideEntities']);
    await ask(host);
    const other = entryRows().find((row) => !['Caterpillar', 'Alice'].includes(rowName(row)))!;
    const name = rowName(other);
    await userEvent.click(within(other).getByText(name));
    await waitFor(() => expect(heading(name)).not.toBeNull());
    await userEvent.click(await retry());
    await waitFor(() => expect(screen.queryByRole('button', RETRY)).toBeNull());
    expect(heading(name)).not.toBeNull();
  });
});
