// @vitest-environment jsdom
// Every read of Master & QC that can fail keeps a way to read again until it works, and nothing it would have said is called absent meanwhile (#3850).
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chaptersOf } from '../../../api/chaptersOf';
import { MOCK_EXPORT_PATHS } from '../../../api/renderEncodeMasterMock';
import { clearToasts, failTwiceMore, fakeClock, findToast, toastTexts } from '../../../fixtures/toasts';
import type { ExportJob, MeasureFileResult, NarrationApi } from '../../../types';
import { createMockDawClient } from '../../../ports/daw';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { PortOverrides } from '../../../ports/usePort';
import { StudioProvider, useOptionalStoreHandle } from '../../../studio/StudioProvider';
import { MasterPage } from './MasterPage';
import { ALL_PASS, CHAPTERS_WITH_CREDITS, PageHost, TWO_FAIL, acx, apiOf, jobOf, noRules } from './testPage';

beforeEach(() => {
  clearToasts();
  localStorage.clear();
  fakeClock();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The message of a read that keeps failing: said once the app has read again by itself, with no button (#5046). */
async function keptFailing(match: string | RegExp) {
  await findFailure();
  await failTwiceMore();
  const toast = await findToast(match);
  expect(toast.action).toBeUndefined();
  return toast;
}
/** The page has met the failure once its Retry is drawn. */
const findFailure = () => screen.findAllByRole('button', { name: /^Read .* again|^Read again/ });

const unreadSaid = (what: string) => `${what} could not be read. The app keeps trying.`;

const READ_AGAIN = 'Read again what could not be read';

/** A read that fails until it is told to work, and can be held out. */
function reading<T>(works: () => Promise<T>, why = 'the disk is asleep') {
  let failing = true;
  let hold: Promise<void> | undefined;
  const read = vi.fn(async () => {
    await hold;
    if (failing) throw new Error(why);
    return works();
  });
  return {
    read,
    work: () => (failing = false),
    held: () => {
      let release: () => void = () => undefined;
      hold = new Promise((resolve) => (release = resolve));
      return async () => {
        hold = undefined;
        await act(async () => release());
      };
    },
  };
}

function mount(files: readonly MeasureFileResult[], overrides: Partial<NarrationApi> = {}, daw?: ReturnType<typeof createMockDawClient>) {
  const api = apiOf(jobOf(files), acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS), ...overrides });
  const page = (
    <main tabIndex={-1}>
      <MasterPage hasManuscript projectFolder="/p" onImport={() => undefined} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
    </main>
  );
  return render(<PageHost api={api}>{daw ? <PortOverrides clients={{ daw }}>{page}</PortOverrides> : page}</PageHost>);
}

const files = () => screen.getByRole('region', { name: 'Per-file checks' });
const again = (card: HTMLElement, name = READ_AGAIN) => within(card).findByRole('button', { name });

/** Enter on the Retry: busy with the keyboard on it while the read is out, the same once it fails again, then gone when it works. */
async function retryByKeyboard(button: HTMLElement, source: ReturnType<typeof reading<never>>, says: string) {
  clearToasts();
  button.focus();
  const before = source.read.mock.calls.length;
  let release = source.held();
  await userEvent.keyboard('{Enter}{Enter}');
  expect(source.read).toHaveBeenCalledTimes(before + 1);
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(document.activeElement).toBe(button);
  await release();
  await findToast(says);
  expect(button.isConnected && button.getAttribute('aria-busy')).toBeNull();
  expect(document.activeElement).toBe(button);
  source.work();
  release = source.held();
  await userEvent.keyboard('{Enter}');
  await release();
  await waitFor(() => expect(button.isConnected).toBe(false));
  expect(toastTexts()).toEqual([]);
}

it('the pickups: says so, keeps a Retry in the files card, and the keyboard goes to the selected row once they are read', async () => {
  const source = reading(async () => ({ pickups: [], leftOut: [] }));
  mount(TWO_FAIL, { pickupsList: source.read });
  await keptFailing(unreadSaid('The pickups'));
  await retryByKeyboard(await again(files()), source as never, unreadSaid('The pickups'));
  expect(document.activeElement).toBe(within(files()).getByRole('row', { selected: true }));
});

it('the recording checks: Text says "Not read", never "Not checked", while the read fails and while it is out', async () => {
  const source = reading(async () => ({ chapterId: 'x', state: 'never', reasons: [] }) as never);
  mount(ALL_PASS.slice(0, 1), { coverageResult: source.read });
  await keptFailing(unreadSaid('The recording checks'));
  const cells = () => within(within(files()).getByRole('row', { name: /^Chapter 1: / }));
  expect(cells().getByText('Not read')).toBeTruthy();
  const release = source.held();
  await userEvent.click(await again(files()));
  expect(cells().getByText('Not read')).toBeTruthy();
  source.work();
  await release();
  await waitFor(() => expect(cells().getByText('Not checked')).toBeTruthy());
  expect(within(files()).queryByRole('button', { name: READ_AGAIN })).toBeNull();
});

it('the chapters: no file is called not checked, and no count of encoded or ready chapters is drawn', async () => {
  const source = reading(async () => chaptersOf(CHAPTERS_WITH_CREDITS));
  mount(ALL_PASS, { manuscriptChapters: source.read });
  await keptFailing(/^The chapters could not be read\./);
  await waitFor(() => expect(within(files()).getAllByText('Not read')).toHaveLength(ALL_PASS.length));
  const card = screen.getByRole('complementary', { name: /^Delivery package/ });
  expect(card.textContent).toContain('Chapters: not read');
  expect(card.textContent).not.toMatch(/encoded|not ready/);
  source.work();
  await userEvent.click(await again(files()));
  await waitFor(() => expect(card.textContent).toMatch(/0 of \d+ encoded/));
});

it('the last check: nothing is called unmeasured before it has been read, and one press brings everything in', async () => {
  const source = reading(async () => jobOf(TWO_FAIL));
  mount([], { measureState: source.read });
  await keptFailing(unreadSaid('The last check'));
  const unsaid = () => {
    expect(document.body.textContent).not.toMatch(/Nothing measured|No measured files|no file measured|not ready|Not checked yet|Check some files first/i);
    // The files card, the consistency card, the package and the report.
    expect(screen.getAllByText('The last check could not be read.')).toHaveLength(4);
  };
  await waitFor(unsaid);
  const release = source.held();
  await userEvent.click(await again(files()));
  unsaid();
  source.work();
  await release();
  await within(files()).findByRole('row', { name: /^Chapter 4: / });
  expect(screen.queryByText('The last check could not be read.')).toBeNull();
});

it('several failed reads are one message, which names what is left, and the page’s Retry reads them all', async () => {
  const pickups = reading(async () => ({ pickups: [], leftOut: [] }));
  const checks = reading(async () => ({ chapterId: 'x', state: 'never', reasons: [] }) as never);
  mount(ALL_PASS.slice(0, 1), { pickupsList: pickups.read, coverageResult: checks.read });
  await keptFailing(/(pickups and the recording checks|recording checks and the pickups) could not be read/i);
  expect(toastTexts()).toHaveLength(1);
  checks.work();
  const before = [pickups, checks].map(({ read }) => read.mock.calls.length);
  await userEvent.click(await again(files()));
  await waitFor(() => expect(toastTexts()).toEqual([`${unreadSaid('The pickups')} Reason: the disk is asleep`]));
  expect([pickups, checks].map(({ read }) => read.mock.calls.length)).toEqual(before.map((calls) => calls + 1));
});

it('a profile the host could not read, so it judges by another, is said and read again with the measurement (delivery_profiles.go)', async () => {
  const why = 'The project manifest could not be read, so the Global default profile judges it: the file is damaged.';
  let damaged = true;
  mount(ALL_PASS, { measureState: async () => (damaged ? { ...jobOf(ALL_PASS), profileNotice: why } : jobOf(ALL_PASS, { ...noRules, platform: 'Other' })) });
  await keptFailing('This project’s delivery profile could not be read, so ACX is used.');
  damaged = false;
  await userEvent.click(await again(files()));
  await waitFor(() => expect(within(files()).queryByRole('button', { name: READ_AGAIN })).toBeNull());
  expect(toastTexts()).toEqual([]);
  expect(files().textContent).toContain('Other');
});

it('a profile the host could not read, with the last check unread too: one press sends one read of the check', async () => {
  const why = 'Your custom delivery profiles could not be read (the file is damaged).';
  const measureState = vi.fn<NarrationApi['measureState']>(async () => ({ ...jobOf(ALL_PASS), profileNotice: why }));
  mount(ALL_PASS, { measureState });
  await keptFailing('Your custom delivery profiles could not be read, so ACX is used.');
  measureState.mockRejectedValue(new Error('the disk is asleep'));
  await act(async () => void window.dispatchEvent(new Event('focus')));
  await failTwiceMore();
  await findToast(/delivery profile.*last check|last check.*delivery profile/i);
  const before = measureState.mock.calls.length;
  await userEvent.click(await again(files()));
  expect(measureState).toHaveBeenCalledTimes(before + 1);
});

it('a read that never answers does not keep the Retry from the others', async () => {
  const pickups = reading(async () => ({ pickups: [], leftOut: [] }));
  const checks = reading(async () => ({ chapterId: 'x', state: 'never', reasons: [] }) as never);
  mount(ALL_PASS.slice(0, 1), { pickupsList: pickups.read, coverageResult: checks.read });
  await keptFailing(/could not be read/);
  const button = await again(files());
  pickups.held();
  await userEvent.click(button);
  await findToast(/recording checks/i);
  expect(button.getAttribute('aria-busy')).toBeNull();
  const before = checks.read.mock.calls.length;
  checks.work();
  await userEvent.click(button);
  expect(checks.read).toHaveBeenCalledTimes(before + 1);
  await waitFor(() => expect(within(files()).getByText('Not checked')).toBeTruthy());
  // Only the one that never answers is left: busy.
  expect(button.getAttribute('aria-busy')).toBe('true');
});

it('the chapters: a Retry keeps what is on screen until it is answered', async () => {
  const source = reading(async () => chaptersOf(CHAPTERS_WITH_CREDITS));
  mount(TWO_FAIL, { manuscriptChapters: source.read });
  await keptFailing(/^The chapters could not be read\./);
  await screen.findByRole('region', { name: /Why it fails/ });
  const main = screen.getByRole('main');
  const titles = () => [...main.querySelectorAll('h2')].map((title) => title.textContent);
  const [cards, table] = [titles(), within(files()).getAllByRole('row').length];
  const release = source.held();
  await userEvent.click(await again(files()));
  expect(titles()).toEqual(cards);
  expect(within(files()).getAllByRole('row')).toHaveLength(table);
  expect(screen.queryByRole('group', { name: 'Loading the delivery package checks' })).toBeNull();
  await release();
  expect(titles()).toEqual(cards);
});

it('the chapters: the message and the Retry go when the app has read them for another page', async () => {
  const source = reading(async () => chaptersOf(CHAPTERS_WITH_CREDITS, '/p'));
  const api = apiOf(jobOf(ALL_PASS), acx, { manuscriptChapters: source.read });
  let load: () => Promise<unknown> = async () => undefined;
  function Elsewhere() {
    const store = useOptionalStoreHandle()!;
    useEffect(() => store.setProject('/p'), [store]);
    load = () => store.load('chapters');
    return null;
  }
  render(
    <PageHost api={api}>
      <StudioProvider>
        <Elsewhere />
        <MasterPage hasManuscript projectFolder="/p" onImport={() => undefined} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
      </StudioProvider>
    </PageHost>,
  );
  await keptFailing(/^The chapters could not be read\./);
  source.work();
  await act(async () => void (await load()));
  await waitFor(() => expect(toastTexts()).toEqual([]));
  expect(within(files()).queryByRole('button', { name: READ_AGAIN })).toBeNull();
  expect(await within(files()).findByRole('row', { name: /^Opening credits/ })).toBeTruthy();
});

const GONE = 'The delivery profile this project chose is no longer there, so it is judged against the Global default.';
it.each([
  ['is gone', GONE, 'This project’s delivery profile is no longer there, so ACX is used.', false],
  [
    'cannot be read',
    `Your custom delivery profiles could not be read (the file is damaged). ${GONE}`,
    'Your custom delivery profiles could not be read, so ACX is used.',
    true,
  ],
])('the chosen profile %s: the chip warns and says which is used, and still opens Delivery', async (_, profileNotice, hint, retry) => {
  mount(ALL_PASS, { measureState: async () => ({ ...jobOf(ALL_PASS), profileNotice }) });
  const chip = await screen.findByTitle(hint);
  expect(chip.textContent).toBe('ACX');
  expect(chip.style.color).toBe('var(--warn-text)');
  if (retry) await failTwiceMore();
  const toast = await findToast(hint);
  expect(toastTexts()).toHaveLength(1);
  expect(toast.action).toBeUndefined();
  expect(!!within(files()).queryByRole('button', { name: READ_AGAIN })).toBe(retry);
});

it('a pick and typed text are kept when a failed read works', async () => {
  const source = reading(async () => lastRun);
  mount(TWO_FAIL, { exportState: source.read });
  await userEvent.click(await screen.findByRole('button', { name: 'Choose files to master…' }));
  const title = await screen.findByRole('textbox', { name: /^Title for Chapter 01/ });
  await userEvent.clear(title);
  await userEvent.type(title, 'Mine');
  await userEvent.click(await within(files()).findByRole('row', { name: /^Chapter 2: / }));
  source.work();
  await userEvent.click(await again(screen.getByRole('region', { name: 'Master to spec' }), 'Read the export again'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Read the export again' })).toBeNull());
  expect((screen.getByRole('textbox', { name: /^Title for Chapter 01/ }) as HTMLInputElement).value).toBe('Mine');
  expect(within(files()).getByRole('row', { selected: true }).textContent).toMatch(/^Chapter 2: /);
});

const lastRun: ExportJob = {
  id: 'export-1',
  kind: 'render_export',
  phase: 'success',
  message: 'Prepared 1 file.',
  percent: 100,
  master: true,
  provider: 'builtin',
  format: 'mp3',
  logs: [],
  elapsed: 0,
  files: [{ kind: 'chapter', title: 'One', path: MOCK_EXPORT_PATHS[0]!, status: 'done', encodedPath: '/out/one.mp3' }],
};

it('the export: says so, keeps a Retry in Master to spec, claims no count, and brings the last run back', async () => {
  const source = reading(async () => lastRun);
  mount(ALL_PASS, { exportState: source.read });
  await keptFailing(unreadSaid('The export'));
  const card = screen.getByRole('region', { name: 'Master to spec' });
  const pack = screen.getByRole('complementary', { name: /^Delivery package/ });
  await waitFor(() => expect(pack.textContent).toContain('Encoded: not read'));
  await retryByKeyboard(await again(card, 'Read the export again'), source as never, unreadSaid('The export'));
  await within(card).findByRole('table', { name: 'Files to export' });
  expect(card.contains(document.activeElement)).toBe(true);
  expect(pack.textContent).toContain('1 of ');
});

it('the mastering chain and the diagnostics: the keyboard goes to their first control, and no threshold or check is called absent', async () => {
  const base = apiOf(jobOf(ALL_PASS));
  const chain = reading(() => base.masteringProviders());
  const diagnostics = reading(() => base.diagnosticsState());
  mount(ALL_PASS, { masteringProviders: chain.read, diagnosticsState: diagnostics.read });
  await keptFailing(/mastering chain/i);
  await findToast(/diagnostics/i);
  const card = screen.getByRole('region', { name: 'Diagnostics' });
  expect(card.textContent).toContain('The diagnostics could not be read.');
  const steps = screen.getByRole('region', { name: 'Mastering chain' });
  expect(steps.textContent).toContain('The mastering chain could not be read.');
  expect(screen.getAllByText('The thresholds could not be read.')).toHaveLength(2);
  expect(document.body.textContent).not.toMatch(/Nothing checked yet|Reading the thresholds/);
  diagnostics.work();
  (await again(card, 'Read the diagnostics again')).focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(within(card).queryByRole('button', { name: 'Read the diagnostics again' })).toBeNull());
  expect(within(card).getByRole('group', { name: 'The files are' }).contains(document.activeElement)).toBe(true);

  await retryByKeyboard(await again(steps, 'Read the mastering chain again'), chain as never, unreadSaid('The mastering chain'));
  expect(document.activeElement?.getAttribute('role')).toBe('radio');
});

it('what the DAW can do: Check again is busy while it reads, keeps the keyboard on a second failure, and hands it to the file’s first action', async () => {
  const daw = createMockDawClient(DAW_SETUPS.reaper, { chapterIds: [], candidateIds: [], findingIds: [] });
  const source = reading(() => works());
  const works = daw.capabilities.bind(daw);
  mount(ALL_PASS, {}, { ...daw, capabilities: source.read });
  const button = await screen.findByRole('button', { name: 'Check again' });
  button.focus();
  let release = source.held();
  await userEvent.keyboard('{Enter}');
  expect(button.getAttribute('aria-busy')).toBe('true');
  await release();
  expect(document.activeElement).toBe(button);
  source.work();
  release = source.held();
  await userEvent.keyboard('{Enter}');
  await release();
  await waitFor(() => expect(button.isConnected).toBe(false));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Play the quietest 5 s' }));
  // The one read serves the whole page.
  expect(screen.getByRole('button', { name: 'Check the files again' }).getAttribute('aria-disabled')).toBeNull();
});

it('a read still out when the page is left says nothing', async () => {
  const source = reading(async () => ({ pickups: [], leftOut: [] }));
  const release = source.held();
  const page = mount(ALL_PASS, { pickupsList: source.read, exportState: source.read as never, coverageResult: source.read as never });
  await screen.findByRole('region', { name: 'Master to spec' });
  page.unmount();
  await release();
  expect(toastTexts()).toEqual([]);
});
