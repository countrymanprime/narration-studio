// @vitest-environment jsdom
// #3850, #5046: Production's reads that say their failure in a message. The message goes after a while; a Retry stays where the missing thing would be until the
// read works, busy while it is out, with the keyboard kept on it when it fails again. The app reads a failed read again by itself, and says so once, after the
// third failure, with no button in the message.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { OverlayHost } from '../../overlay/OverlayHost';
import { overlay } from '../../overlay/overlayService';
import { contextItemsFor } from '../../registries/context';
import { StudioProvider } from '../../studio/StudioProvider';
import type { ChapterStatus, NarrationApi } from '../../types';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { TooltipProvider } from '../primitives/Tooltip';
import type { Notify } from '../primitives/Toast';
import { ProductionPage } from './ProductionPage';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
});

/** One read of the host that a test answers by hand once it is held. */
function heldRead<
  K extends 'pickupsList' | 'chapterTrackMapList' | 'chapterTrackLinks' | 'creditsStatuses' | 'findingsSummary' | 'measureState' | 'scriptPrepList',
>(method: K) {
  const answer = createMockApi()[method] as () => Promise<unknown>;
  let held = false;
  const out: { resolve: () => void; reject: () => void }[] = [];
  const read = vi.fn(() =>
    held
      ? new Promise((resolve, reject) => out.push({ resolve: () => resolve(answer()), reject: () => reject(new Error('the file is locked')) }))
      : Promise.reject(new Error('the file is locked')),
  );
  return {
    overrides: { [method]: read } as unknown as Partial<NarrationApi>,
    read,
    hold: () => (held = true),
    settle: (how: 'resolve' | 'reject') => act(async () => out.splice(0).forEach((call) => call[how]())),
  };
}

// As the app's own: a message on the overlay, by its topic.
const notify: Notify = (text, tone, action, _progress, _key, topic) => void overlay.toast(text, { tone, action, topic });

async function page(overrides: Partial<NarrationApi>, initial: Parameters<typeof createMockApi>[1] = {}) {
  const api = createMockApi(overrides, initial);
  const data = await api.bootstrap();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <TooltipProvider>
            <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
              <main tabIndex={-1}>
                <ProductionPage
                  data={data}
                  go={vi.fn()}
                  notify={notify}
                  goToScript={vi.fn()}
                  goToBooth={vi.fn()}
                  refreshBootstrap={async () => {}}
                  dawConnectGraceMs={0}
                />
              </main>
            </ChapterTrackStateProvider>
          </TooltipProvider>
        </StudioProvider>
        <OverlayHost />
      </ApiProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('table', { name: 'Chapter pipeline' });
}

const messages = () =>
  overlay
    .getSnapshot()
    .toasts.filter((toast) => toast.tone === 'error')
    .map((toast) => toast.text);

/** Lets the app read again by itself twice (#5046). */
// In two steps: the wait for the second read is set once the first has been drawn.
const failTwiceMore = async () => {
  for (const ms of [2000, 10_000]) await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
};
const PICKUPS_SAID = 'The pickups could not be read. The app keeps trying.';
const CREDITS_SAID = 'The credits could not be read. The app keeps trying.';
const said = (what: string) => `${what} could not be read. The app keeps trying. Reason: the file is locked`;

const LINKS_SAID = said('The track links');
/** A press that fails is said at once. */
const LINKS_PRESS_SAID = 'The chapters’ track links could not be read: the file is locked';

const openCredits = async () => {
  const row = await screen.findByRole('row', { name: /Opening credits/ });
  act(() =>
    contextItemsFor(row)
      ?.find((item) => item.key === 'credits')
      ?.onSelect(),
  );
  await screen.findByRole('dialog', { name: 'Opening credits' });
};

const card = (title: string) => within(screen.getByRole('region', { name: title }));

const READS = [
  { what: 'the pickups', method: 'pickupsList', quiet: PICKUPS_SAID, retry: () => card('Next up').findByRole('button', { name: 'Read the pickups again' }) },
  {
    what: 'the track links',
    method: 'chapterTrackMapList',
    quiet: LINKS_SAID,
    pressed: LINKS_PRESS_SAID,
    retry: () => card('Chapter pipeline').findByRole('button', { name: 'Read again what could not be read' }),
  },
  {
    what: "the links' detail alone",
    method: 'chapterTrackLinks',
    quiet: LINKS_SAID,
    pressed: LINKS_PRESS_SAID,
    retry: () => card('Chapter pipeline').findByRole('button', { name: 'Read again what could not be read' }),
  },
  ...(
    [
      ['findingsSummary', 'The proof notes'],
      ['measureState', 'The delivery check'],
      ['scriptPrepList', 'The chapters’ prep'],
    ] as const
  ).map(([method, name]) => ({
    what: `the cells' ${method}`,
    method,
    quiet: said(name),
    retry: () => card('Chapter pipeline').findByRole('button', { name: 'Read again what could not be read' }),
  })),
  {
    what: 'the credits',
    method: 'creditsStatuses',
    quiet: CREDITS_SAID,
    open: openCredits,
    retry: async () => within(await screen.findByRole('dialog', { name: 'Opening credits' })).findByRole('button', { name: 'Retry' }),
  },
] as const;

describe.each(READS)('$what that cannot be read', ({ method, retry, ...rest }) => {
  it('are said, and the Retry on the page outlasts the message, keeps the keyboard on a second failure and goes when they are read', async () => {
    const quiet = 'quiet' in rest ? rest.quiet : undefined;
    if (quiet) vi.useFakeTimers({ shouldAdvanceTime: true });
    const host = heldRead(method);
    await page(host.overrides);
    if (quiet) {
      expect(messages()).toEqual([]);
      await failTwiceMore();
    }
    await waitFor(() => expect(messages()).toEqual([quiet ?? expect.stringContaining('the file is locked')]));
    if (quiet) expect(overlay.getSnapshot().toasts[0]!.action).toBeUndefined();
    // The message has left by itself.
    act(() => overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id)));
    if ('open' in rest) await rest.open();
    const button = await retry();
    const home = button.closest('section, [role="dialog"]');

    host.hold();
    const before = host.read.mock.calls.length;
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    // A second press joins the read that is out.
    await userEvent.keyboard('{Enter}');
    expect(host.read.mock.calls.length).toBe(before + 1);
    await host.settle('reject');
    await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(button);
    // A press that fails says nothing more, except of the links: that press is said at once.
    expect(messages()).toEqual('pressed' in rest ? [rest.pressed] : []);

    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await host.settle('resolve');
    await waitFor(() => expect(button.isConnected).toBe(false));
    // What was said is no longer so, and the keyboard is on what came in, in the same card or panel.
    await waitFor(() => expect(messages()).toEqual([]));
    expect(document.activeElement).not.toBe(document.querySelector('main'));
    expect(home!.contains(document.activeElement)).toBe(true);
  });
});

it('the credits panel shows the credits in place of its Retry once they are read', async () => {
  const host = heldRead('creditsStatuses');
  await page(host.overrides);
  await openCredits();
  const dialog = within(screen.getByRole('dialog', { name: 'Opening credits' }));
  expect(await dialog.findByText('The credits could not be read.')).toBeTruthy();
  host.hold();
  await userEvent.click(dialog.getByRole('button', { name: 'Retry' }));
  await host.settle('resolve');
  expect(await dialog.findByRole('link', { name: 'Open in Script' })).toBeTruthy();
});

const PIPELINE_RETRY = { name: 'Read again what could not be read' };
const rowNamed = (name: RegExp) => screen.queryByRole('row', { name });

it('credit templates that cannot be read take the credits rows with them: the pipeline keeps a Retry, which brings the rows back', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const host = { creditsRead: 'fails' as 'fails' | undefined };
  await page({}, host);
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  expect(rowNamed(/Opening credits/)).toBeNull();
  await failTwiceMore();
  expect(messages()).toEqual([CREDITS_SAID]);
  host.creditsRead = undefined;
  await userEvent.click(button);
  await waitFor(() => expect(rowNamed(/Opening credits/)).toBeTruthy());
  await waitFor(() => expect(button.isConnected).toBe(false));
  // The row's menu knows the chapter that came back.
  const items = contextItemsFor(rowNamed(/Opening credits/)!);
  expect(items?.find((item) => item.key === 'editing')?.unavailable).toBeUndefined();
});

it('the credits keep their Retry when only the chapter list could not be read after them', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const host = { creditsRead: 'fails' as 'fails' | undefined };
  const base = createMockApi({}, host);
  let listFails = false;
  await page({ manuscriptChapters: async () => (listFails ? Promise.reject(new Error('the list is locked')) : base.manuscriptChapters()) }, host);
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  host.creditsRead = undefined;
  listFails = true;
  await userEvent.click(button);
  await failTwiceMore();
  await waitFor(() => expect(messages()).toEqual([CREDITS_SAID]));
  expect(button.isConnected).toBe(true);
  listFails = false;
  await userEvent.click(button);
  await waitFor(() => expect(rowNamed(/Opening credits/)).toBeTruthy());
  await waitFor(() => expect(button.isConnected).toBe(false));
});

it("the links message has no button, and the page's Retry pressed twice is one read", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const host = heldRead('chapterTrackMapList');
  await page(host.overrides);
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  await failTwiceMore();
  await waitFor(() => expect(messages()).toEqual([LINKS_SAID]));
  expect(overlay.getSnapshot().toasts.find((entry) => entry.tone === 'error')!.action).toBeUndefined();
  host.hold();
  const before = host.read.mock.calls.length;
  await userEvent.click(button);
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
  await userEvent.click(button);
  expect(host.read.mock.calls.length).toBe(before + 1);
});

it('links that cannot be read are said so, not said to be missing or loading', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await page(heldRead('chapterTrackLinks').overrides);
  await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  await failTwiceMore();
  await waitFor(() => expect(messages()).toEqual([LINKS_SAID]));
  const row = rowNamed(/Chapter 1:/)!;
  const items = contextItemsFor(row)!;
  expect(items.find((item) => item.key === 'goto')?.unavailable).toBe('The chapters’ track links could not be read');
  expect(items.find((item) => item.key === 'track')?.unavailable).toBe('The chapters’ track links could not be read');
  await userEvent.hover(within(row).getByRole('button', { name: /: Record / }));
  expect(await screen.findByText(/Recording check: Not read/)).toBeTruthy();
});

it('a pickups Retry that hangs is not busy once a newer read has answered', async () => {
  let answer: 'fails' | 'hangs' | 'works' = 'fails';
  let event = () => {};
  const base = createMockApi();
  await page({
    pickupsList: () => (answer === 'fails' ? Promise.reject(new Error('locked')) : answer === 'hangs' ? new Promise(() => {}) : base.pickupsList()),
    subscribePickups: (listener) => {
      event = () => listener({} as never);
      return () => {};
    },
  });
  const retry = () => card('Next up').findByRole('button', { name: 'Read the pickups again' });
  const button = await retry();
  answer = 'hangs';
  await userEvent.click(button);
  expect(button.getAttribute('aria-busy')).toBe('true');
  answer = 'works';
  await act(async () => event());
  await waitFor(() => expect(button.isConnected).toBe(false));
  answer = 'fails';
  await act(async () => event());
  expect((await retry()).getAttribute('aria-busy')).not.toBe('true');
});

// #4906: the cells with a read of their own. Which cells each read fills, by the start of their name's end.
const CELL_READS = [
  { method: 'findingsSummary', what: 'The proof notes', columns: ['Proof'] },
  { method: 'measureState', what: 'The delivery check', columns: ['Master', 'QC'] },
  { method: 'scriptPrepList', what: 'The chapters’ prep', columns: ['Prep'] },
] as const;
const cellsOf = (column: string) => card('Chapter pipeline').getAllByRole('button', { name: new RegExp(`: ${column} `) });
const unreadCells = (column: string) => cellsOf(column).filter((cell) => /not read$/.test(cell.getAttribute('aria-label')!));

it.each(CELL_READS)('$method that fails says "Not read" on its cells alone, and one press fills them', async ({ method, what, columns }) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const host = heldRead(method);
  const others = CELL_READS.filter((read) => read.method !== method);
  const base = createMockApi();
  const spies = others.map((read) => vi.fn(() => (base[read.method] as () => Promise<unknown>)()));
  await page({ ...host.overrides, ...Object.fromEntries(others.map((read, at) => [read.method, spies[at]])) });
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  await failTwiceMore();
  await waitFor(() => expect(messages()).toEqual([said(what)]));
  for (const column of columns) expect(unreadCells(column)).toHaveLength(cellsOf(column).length);
  for (const column of others.flatMap((read) => [...read.columns])) expect(unreadCells(column)).toEqual([]);
  await userEvent.hover(unreadCells(columns[0])[0]!);
  expect(await screen.findByText(/Not read$/, { selector: '[role="tooltip"], [role="tooltip"] *' })).toBeTruthy();

  const before = spies.map((spy) => spy.mock.calls.length);
  host.hold();
  await userEvent.click(button);
  // Still not read while the read is out.
  expect(unreadCells(columns[0]).length).toBeGreaterThan(0);
  await host.settle('resolve');
  await waitFor(() => expect(button.isConnected).toBe(false));
  for (const column of columns) expect(unreadCells(column)).toEqual([]);
  expect(spies.map((spy) => spy.mock.calls.length)).toEqual(before);
});

it('all three unread are one message and one Retry, which stays for the one that fails again and leaves the others alone', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const hosts = CELL_READS.map((read) => heldRead(read.method));
  await page(Object.assign({}, ...hosts.map((host) => host.overrides)));
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  await failTwiceMore();
  await waitFor(() => expect(messages()).toEqual([said('Parts of the chapter pipeline')]));
  hosts.forEach((host) => host.hold());
  await userEvent.click(button);
  expect(button.getAttribute('aria-busy')).toBe('true');
  await hosts[0]!.settle('resolve');
  await hosts[1]!.settle('reject');
  // One is still out: a press reads the one that failed, and joins the other.
  await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
  const calls = hosts.map((host) => host.read.mock.calls.length);
  await userEvent.click(button);
  expect(hosts.map((host) => host.read.mock.calls.length)).toEqual([calls[0], calls[1]! + 1, calls[2]]);
  await hosts[1]!.settle('resolve');
  await hosts[2]!.settle('resolve');
  await waitFor(() => expect(button.isConnected).toBe(false));
  await waitFor(() => expect(messages()).toEqual([]));
});

it('an unread delivery check is not said to be unmeasured in the figures', async () => {
  await page(heldRead('measureState').overrides);
  await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  expect(screen.getByRole('button', { name: /Delivery check/ }).textContent).toBe('Delivery check—Not read');
});

it('the pickups cells of the recorded chapters say "Not read", and the pipeline\'s Retry and Next up\'s are one read of them (#4906)', async () => {
  const host = heldRead('pickupsList');
  const findingsSummary = vi.fn(createMockApi().findingsSummary);
  await page({ ...host.overrides, findingsSummary });
  const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
  const nextUp = card('Next up').getByRole('button', { name: 'Read the pickups again' });
  expect(unreadCells('Pickups').length).toBeGreaterThan(0);
  host.hold();
  const before = host.read.mock.calls.length;
  const notesRead = findingsSummary.mock.calls.length;
  await userEvent.click(button);
  expect(nextUp.getAttribute('aria-busy')).toBe('true');
  await userEvent.click(nextUp);
  expect(host.read.mock.calls.length).toBe(before + 1);
  await host.settle('resolve');
  await waitFor(() => expect(button.isConnected).toBe(false));
  expect(nextUp.isConnected).toBe(false);
  expect(unreadCells('Pickups')).toEqual([]);
  expect(findingsSummary.mock.calls.length).toBe(notesRead);
});

/** The book with every chapter at one stage. */
const allAt = (status: ChapterStatus): Partial<NarrationApi> => {
  const base = createMockApi();
  return {
    manuscriptChapters: async () => {
      const list = await base.manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, status })) };
    },
  };
};

it('unread pickups leave the pipeline without a Retry while no chapter is recorded: no cell of it misses them', async () => {
  await page({ ...heldRead('pickupsList').overrides, ...allAt('not_started') });
  await card('Next up').findByRole('button', { name: 'Read the pickups again' });
  expect(card('Chapter pipeline').queryAllByLabelText(/: Pickups not read$/)).toEqual([]);
  expect(card('Chapter pipeline').queryByRole('button', PIPELINE_RETRY)).toBeNull();
});

it('an empty Next up says the delivery check could not be read, not that nothing is left', async () => {
  await page({ ...heldRead('measureState').overrides, ...allAt('not_started'), pickupsList: async () => ({ pickups: [], leftOut: [] }) });
  expect(await card('Next up').findByText('The delivery check could not be read.')).toBeTruthy();
});

it.each(['chapterTrackLinks', 'creditsStatuses', 'pickupsList'] as const)(
  'the Retry can be pressed for a cell read that failed while the read of %s is still out',
  async (method) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const other = heldRead(method);
    const notes = heldRead('findingsSummary');
    await page({ ...other.overrides, ...notes.overrides });
    const button = await card('Chapter pipeline').findByRole('button', PIPELINE_RETRY);
    await failTwiceMore();
    await waitFor(() => expect(messages().join(' ')).toMatch(/proof notes/i));
    other.hold();
    notes.hold();
    await userEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await notes.settle('reject');
    await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    const before = [other.read.mock.calls.length, notes.read.mock.calls.length];
    await userEvent.click(button);
    expect([other.read.mock.calls.length, notes.read.mock.calls.length]).toEqual([before[0], before[1]! + 1]);
  },
);
