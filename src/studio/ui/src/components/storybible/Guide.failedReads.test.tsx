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
import { UnsavedDraftsProvider } from '../../studio/drafts/unsavedDrafts';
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
    // The entries are read from this host, so they are created there.
    ...(methods.includes('guideEntities') ? { guideCreate: base.guideCreate } : {}),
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
            <UnsavedDraftsProvider>
              <CommandRouter>
                <Link to="/story-bible#caterpillar">To the Caterpillar</Link>
                <main tabIndex={-1}>
                  <Guide notify={vi.fn()} goToManuscript={vi.fn()} />
                </main>
              </CommandRouter>
            </UnsavedDraftsProvider>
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

const rowOf = (name: string) => entryRows().find((row) => rowName(row) === name)!;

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

const PARTS = 'Parts of the Story Bible could not be read: the file is locked';

it('several failed reads share one Retry and one message, which is rewritten as they work and goes with the last', async () => {
  const host = await page(['extractionList', 'extractionSources', 'guideTypes', 'manuscriptChapters']);
  const panel = within(screen.getByRole('region', { name: 'Entries' }));
  await waitFor(() => expect(errors()).toEqual([PARTS]));
  expect(panel.getAllByRole('button', { name: /Retry|Read again/ })).toHaveLength(1);
  const button = await retry();

  // The message's Retry is the page's: every read that failed.
  host.set('held', ['extractionList']);
  const before = { list: host.count('extractionList'), sources: host.count('extractionSources'), types: host.count('guideTypes') };
  await act(async () => toastSaying(PARTS).action!.onAction());
  expect(host.count('extractionList')).toBe(before.list + 1);
  expect(host.count('extractionSources')).toBe(before.sources + 1);
  expect(errors()).toEqual([PARTS]);
  // One read that is out swallows no press for the others.
  expect(button.getAttribute('aria-busy')).not.toBe('true');
  host.set('works', ['extractionSources', 'guideTypes', 'manuscriptChapters']);
  await userEvent.click(button);
  await waitFor(() => expect(errors()).toEqual([READS[1]!.says]));
  expect(host.count('extractionList')).toBe(before.list + 1);
  await waitFor(() => expect(panel.queryByText(/Could not read/)).toBeNull());
  // Only the read that is out is left, so now the button is busy.
  expect(button.getAttribute('aria-busy')).toBe('true');
  await host.settle('resolve');
  await waitFor(() => expect(button.isConnected).toBe(false));
  expect(errors()).toEqual([]);
});

it('a further failure is said again when the one message was closed and its sentence is the same', async () => {
  let fail = (_: Error) => {};
  await page([], {
    extractionList: () => Promise.reject(new Error('the file is locked')),
    extractionSources: () => Promise.reject(new Error('the file is locked')),
    extractionScanState: () => new Promise((_, reject) => (fail = reject)),
  });
  await waitFor(() => expect(errors()).toEqual([PARTS]));
  clearToasts();
  await act(async () => fail(new Error('the file is locked')));
  expect(errors()).toEqual([PARTS]);
});

it('one press is said once, when the last of its reads has answered', async () => {
  const host = await page(['extractionList', 'extractionSources', 'extractionScanState']);
  await waitFor(() => expect(errors()).toEqual([PARTS]));
  clearToasts();
  host.set('held');
  await userEvent.click(await retry());
  const toast = vi.spyOn(overlay, 'toast');
  await host.settle('reject', ['extractionList']);
  await host.settle('reject', ['extractionSources']);
  expect(toast).not.toHaveBeenCalled();
  await host.settle('reject', ['extractionScanState']);
  await waitFor(() => expect(errors()).toEqual([PARTS]));
  expect(toast).toHaveBeenCalledTimes(1);

  // A message rewritten while the press was out is not said a second time for the press.
  await userEvent.click(await retry());
  toast.mockClear();
  await host.settle('resolve', ['extractionList']);
  await host.settle('resolve', ['extractionSources']);
  await host.settle('reject', ['extractionScanState']);
  await waitFor(() => expect(errors()).toEqual([READS[3]!.says]));
  expect(toast.mock.calls.filter(([text]) => text === READS[3]!.says)).toHaveLength(1);
  toast.mockRestore();
});

it('the one message gives the reason of the read that failed first', async () => {
  let fail = (_: Error) => {};
  await page([], {
    extractionList: () => new Promise((_, reject) => (fail = reject)),
    extractionSources: () => Promise.reject(new Error('the first reason')),
  });
  await waitFor(() => expect(errors()).toEqual(['The names of the suggestions’ sources could not be read: the first reason']));
  await act(async () => fail(new Error('the second reason')));
  expect(errors()).toEqual(['Parts of the Story Bible could not be read: the first reason']);
});

it("the panel's Retry reads the types for the open entry too", async () => {
  const host = await page(['guideTypes']);
  expect(await screen.findByText(/Could not read which entries can speak/)).toBeTruthy();
  host.set('works');
  await userEvent.click(await retry());
  await waitFor(() => expect(screen.queryByText(/Could not read which entries can speak/)).toBeNull());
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

it('an open entry says its suggestions were not read, with no Retry of its own, and keeps an earlier list', async () => {
  const said = 'The suggestions for this entry could not be read.';
  const host = await page(['extractionList']);
  const line = await screen.findByText(said);
  expect(within(line).queryByRole('button')).toBeNull();
  expect(screen.getAllByRole('button', RETRY)).toHaveLength(1);
  host.set('works');
  await userEvent.click(await retry());
  await waitFor(() => expect(screen.queryByText(said)).toBeNull());
  await userEvent.click(within(rowOf('White Rabbit')).getByText('White Rabbit'));
  expect(await screen.findByText(/^Suggested · /)).toBeTruthy();
  host.set('fails');
  await host.endJob('extraction_scan');
  await retry();
  expect(screen.getByText(/^Suggested · /)).toBeTruthy();
  expect(screen.queryByText(said)).toBeNull();
});

it('a search that finds nothing keeps Clear filters while the suggestions are unread', async () => {
  await page(['extractionList'], {}, { show: 'review' });
  await userEvent.type(await screen.findByRole('textbox', { name: 'Search entries' }), 'zzz');
  expect(await screen.findByText('The suggestions could not be read.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() => expect(rowOf('Alice')).toBeTruthy());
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
    expect(rowOf('Caterpillar').dataset.entryId).toBe('caterpillar');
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

  it('gives way to a press on the row already open', async () => {
    const host = await page(['guideEntities']);
    await ask(host);
    await userEvent.click(within(rowOf('Alice')).getByText('Alice'));
    await userEvent.click(await retry());
    await waitFor(() => expect(screen.queryByRole('button', RETRY)).toBeNull());
    expect(heading('Alice')).not.toBeNull();
  });

  const edit = async () => userEvent.click(screen.getByRole('button', { name: 'Edit this entry' }));
  const type = async () => {
    await edit();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' typed');
  };
  const again = {
    'the Retry': async () => userEvent.click(await retry()),
    'a reading in the background': (host: Awaited<ReturnType<typeof page>>) => host.endJob('story_bible'),
  };
  it.each(Object.entries(again))('takes no typed text away with %s, whether it was typed before the link or after', async (_, readAgain) => {
    for (const first of [true, false]) {
      const host = await page(['guideEntities']);
      if (first) await type();
      await ask(host);
      if (!first) await type();
      await readAgain(host);
      await waitFor(() => expect(screen.queryByRole('button', RETRY)).toBeNull());
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Alice typed');
      // Nor does a later read, once the text is no longer held.
      await userEvent.clear(screen.getByRole('textbox', { name: 'Name' }));
      await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Alice');
      await host.endJob('story_bible');
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Alice');
      host.unmount();
    }
  });

  it('does not close an editor opened since, with nothing typed in it yet', async () => {
    const host = await page(['guideEntities']);
    await ask(host);
    await edit();
    await userEvent.click(await retry());
    await waitFor(() => expect(screen.queryByRole('button', RETRY)).toBeNull());
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Alice');
  });

  it('is asked for once: deleted after it opened, a later read does not ask for it again', async () => {
    const host = await page([]);
    await userEvent.click(screen.getByRole('link', { name: 'To the Caterpillar' }));
    await waitFor(() => expect(heading('Caterpillar')).not.toBeNull());
    await edit();
    await userEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /^Delete/ }));
    await waitFor(() => expect(rowOf('Caterpillar')).toBeUndefined());
    await host.endJob('story_bible');
    expect(heading('Alice')).not.toBeNull();
    expect(screen.queryByRole('alert', { name: 'Link not opened' })).toBeNull();
  });

  const create = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    const box = await screen.findByRole('textbox', { name: 'Name' });
    await userEvent.clear(box);
    await userEvent.type(box, name);
    await userEvent.click(screen.getByRole('button', { name: 'Choose category' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Character/ }));
  };

  it('a new entry with a typed name opens, however soon the entries answer', async () => {
    await page([]);
    await create('Dormouse');
    await waitFor(() => expect(rowOf('Dormouse')).toBeTruthy());
    expect(heading('Dormouse')).not.toBeNull();
  });

  it('a new entry does not take away text typed in the open entry while the entries are read', async () => {
    const host = await page(['guideEntities']);
    host.set('works');
    await host.endJob('story_bible');
    host.set('held');
    await create('Dormouse');
    await waitFor(() => expect(heading('Alice')).not.toBeNull());
    await type();
    await host.settle('resolve');
    await waitFor(() => expect(rowOf('Dormouse')).toBeTruthy());
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Alice typed');
  });
});
