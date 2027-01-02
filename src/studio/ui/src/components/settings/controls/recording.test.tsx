// @vitest-environment jsdom
import { clearToasts, findToast, toastTexts, fakeClock, failTwiceMore } from '../../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../../api/ApiContext';
import { DAW_CAPABILITIES, type DawCapabilities } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import type { MockApiSeed } from '../../../api/mockHost/state';
import { expectHolderCleanAfterSave } from '../../../studio/drafts/holderContract';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../../studio/drafts/unsavedDrafts';
import { StudioProvider } from '../../../studio/StudioProvider';
import { ThemeProvider } from '../../../theme/ThemeContext';
import type { NarrationApi } from '../../../types';
import type { Notify } from '../../primitives/Toast';
import { TooltipProvider } from '../../primitives/Tooltip';
import { SettingsPage } from '../page/SettingsPage';
import { engineChanged, onEngineChanged } from '../data/engineSignal';
import { brand } from '../../../brand.gen';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

// The registry the page's holders joined, for the tests that ask it to save.
let registry: ReturnType<typeof useUnsavedDrafts>;
function RegistryProbe() {
  registry = useUnsavedDrafts();
  return null;
}

async function renderPage({
  api = createMockApi(),
  category,
  advanced = false,
  notify = vi.fn(),
  onLinkDawFile = vi.fn(),
}: {
  api?: NarrationApi;
  category: string;
  advanced?: boolean;
  notify?: Notify;
  onLinkDawFile?: () => void;
}) {
  const data = await api.bootstrap();
  render(
    <MemoryRouter>
      <UnsavedDraftsProvider>
        <RegistryProbe />
        <ThemeProvider>
          <ApiProvider api={api}>
            <StudioProvider>
              <TooltipProvider>
                {/* The shell's focusable landmark, which a Retry that goes away hands focus to. */}
                <main tabIndex={-1}>
                  <SettingsPage
                    data={data}
                    notify={notify}
                    onDirtyChange={vi.fn()}
                    registerActions={vi.fn()}
                    onProjectDataCleared={async () => undefined}
                    onLinkDawFile={onLinkDawFile}
                    go={vi.fn()}
                    refreshBootstrap={async () => undefined}
                  />
                </main>
              </TooltipProvider>
            </StudioProvider>
          </ApiProvider>
        </ThemeProvider>
      </UnsavedDraftsProvider>
    </MemoryRouter>,
  );
  const nav = screen.getByRole('navigation', { name: 'Settings categories' });
  fireEvent.click(within(nav).getByRole('button', { name: new RegExp(`^${category}`) }));
  await screen.findByRole('heading', { level: 2, name: category });
  if (advanced) fireEvent.click(await screen.findByRole('button', { name: /Advanced/ }));
  return { api, notify, onLinkDawFile };
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const foundSeed: MockApiSeed = { dawChoice: { linkedFile: null, foundFiles: ['Alice.rpp'] }, daw: { connected: false } };
const notRunningSeed: MockApiSeed = { dawChoice: { linkedFile: 'Alice.rpp', bridge: true, chosen: 'REAPER' }, daw: { connected: true, reachable: false } };

afterEach(() => void vi.useRealTimers());

describe('Recording & DAW: Record with', () => {
  it('shows why the project’s choice could not be read, from the one holder, until a read succeeds', async () => {
    fakeClock();
    const base = createMockApi();
    let failing = true;
    await renderPage({
      api: createMockApi({
        dawChoice: async () => {
          if (failing) throw new Error('the host did not answer');
          return base.dawChoice();
        },
      }),
      category: 'Recording & DAW',
    });
    await failTwiceMore();
    expect((await findToast('How this project records could not be read')).action).toBeUndefined();
    expect(screen.getByText('No recording choice to show.')).toBeTruthy();
    failing = false;
    // Another cause for a read (a change of the engine) succeeds: the reason goes and the radios come.
    // `engineChanged` reaches only the listeners that exist; the card's holder is one, so this call is the whole cause. The no-op listener only keeps the signal in use.
    const stop = onEngineChanged(() => {});
    engineChanged();
    stop();
    await screen.findByRole('radiogroup', { name: 'Record with' });
    await waitFor(() => expect(toastTexts().filter((text) => text.includes('could not be read'))).toEqual([]));
    expect(screen.queryByText('No recording choice to show.')).toBeNull();
  });

  // The header chip adopts the host's answer to an accepted choice at once and keeps it when the read after it fails, so the answer has to travel with the signal.
  it('hands the accepted choice to the header chip with the change, for the radio and for Reset to defaults', async () => {
    const heard: Array<string | undefined> = [];
    const stop = onEngineChanged((accepted) => heard.push(accepted?.daw));
    const base = createMockApi({}, { dawChoice: { chosen: 'REAPER' }, daw: { daw: 'REAPER' } });
    await renderPage({ api: base, category: 'Recording & DAW' });
    fireEvent.click(await screen.findByRole('radio', { name: /^Audacity/ }));
    await waitFor(() => expect(heard).toEqual(['Audacity']));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(heard).toEqual(['Audacity', 'REAPER']));
    stop();
  });

  it('chooses the recorder: REAPER, Audacity or built-in', async () => {
    const api = createMockApi({}, { daw: {} });
    const choose = vi.spyOn(api, 'dawChoose');
    await renderPage({ api, category: 'Recording & DAW' });
    const group = await screen.findByRole('radiogroup', { name: 'Record with' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'REAPER. Recordings live in the DAW.',
      'Audacity. Recordings live in the DAW.',
      'Built-in recorder. Recordings live in the app.',
    ]);
    await waitFor(() => expect(radios[0]!.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(radios[1]!);
    await waitFor(() => expect(choose).toHaveBeenCalledWith('Audacity'));
    // REAPER's file is linked, so the built-in recorder is a last resort behind a confirm that says what changes.
    fireEvent.click(within(group).getAllByRole('radio')[0]!);
    await waitFor(() => expect(choose).toHaveBeenCalledWith('REAPER'));
    fireEvent.click(radios[2]!);
    const confirm = await screen.findByRole('alertdialog', { name: 'Stop recording with REAPER?' });
    expect(confirm.textContent).toContain('Takes already recorded in REAPER stay in REAPER, but the Booth, Editing and Proof stop reading them');
    expect(choose).not.toHaveBeenCalledWith('Built-in');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Switch to the built-in recorder' }));
    await waitFor(() => expect(choose).toHaveBeenCalledWith('Built-in'));
    await waitFor(() => expect(within(group).getAllByRole('radio')[2]!.getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByText('Recording happens in the app. Nothing to connect.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull();
  });

  it('an Audacity that cannot record yet says what choosing it still does, since the press switches the project (#3339)', async () => {
    await renderPage({ api: createMockApi({}, { daw: {} }), category: 'Recording & DAW' });
    const group = await screen.findByRole('radiogroup', { name: 'Record with' });
    const audacity = within(group).getByRole('radio', { name: /^Audacity/ });
    await waitFor(() => expect(group.textContent).toContain('Record is not available with Audacity yet.'));
    // The sentence about what the press does is behind a "?", not drawn in the page.
    expect(within(group).getByRole('button', { name: 'About choosing Audacity' })).toBeTruthy();
    expect(group.textContent).not.toContain('Choosing it still switches');
    expect(audacity.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('a REAPER that is not running stays chosen, says so, and Test connection fails', async () => {
    await renderPage({ api: createMockApi({}, notRunningSeed), category: 'Recording & DAW' });
    expect(await screen.findByText('Not answering')).toBeTruthy();
    // The card says what the app does; it never offers another recorder or steps to run in REAPER.
    const card = screen.getByRole('group', { name: 'Connection' });
    // The card keeps one line, the file; the state's explanation is behind the "?", so a DAW that drops moves nothing (#4060).
    expect(card.textContent).not.toMatch(/another recorder|built-in|action list|Load ReaScript|Start it here/i);
    expect(screen.queryByText(/Check that REAPER is open/)).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'About this connection' }));
    expect((await screen.findByText(/Start it here and it connects\./)).textContent).not.toMatch(/another recorder|built-in|action list|Load ReaScript/i);
    expect(screen.getByRole('radio', { name: /^REAPER\./ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect((await findToast('No answer from REAPER.')).tone).toBe('error');
    // A toast, not text in the card: nothing moves under the press.
    expect(card.textContent).not.toContain('No answer');
  });

  it('drops a failed Test connection result once another project file is linked, since it was about the old one', async () => {
    const api = createMockApi({}, notRunningSeed);
    let update: (() => void) | undefined;
    vi.spyOn(api, 'subscribeDawCapabilities').mockImplementation((onUpdate) => {
      update = () => onUpdate(undefined as never);
      return () => undefined;
    });
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await screen.findByText('Not answering')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await findToast('No answer from REAPER.');
    const current = await api.dawChoice();
    vi.spyOn(api, 'dawChoice').mockResolvedValue({ ...current, linkedFile: 'Other.rpp' });
    update?.();
    expect(await screen.findByText(/Linked to Other\.rpp/)).toBeTruthy();
    await waitFor(() => expect(toastTexts()).not.toContain('No answer from REAPER.'));
  });

  it('a refused choice says first that it was not changed, and the button under test is busy without a spinner', async () => {
    const api = createMockApi({ dawChoose: () => Promise.reject(new Error('the project file is read-only')) });
    await renderPage({ api, category: 'Recording & DAW' });
    fireEvent.click(await screen.findByRole('radio', { name: /^Audacity/ }));
    await findToast('The recording choice was not changed: the project file is read-only');
    const test = screen.getByRole('button', { name: 'Test connection' });
    fireEvent.click(test);
    expect(test.getAttribute('aria-busy')).toBe('true');
    expect(test.querySelector('svg')).toBeNull();
    await waitFor(() => expect(test.getAttribute('aria-busy')).toBeNull());
  });

  it('Test connection reads the host again and says when it answered', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'dawChoice');
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await screen.findByText('REAPER linked')).toBeTruthy();
    const before = read.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(toastTexts()).toContainEqual(expect.stringMatching(/^Connected\. Answered in \d+ ms\.$/)));
    expect(read.mock.calls.length).toBeGreaterThan(before);
  });

  it('a test answered after the narrator left the category raises no result there', async () => {
    const api = createMockApi();
    const current = await api.dawChoice();
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await screen.findByText('REAPER linked')).toBeTruthy();
    // Start REAPER stays in the card while REAPER answers, off with its reason (#4060).
    expect(screen.getByRole('button', { name: 'Start REAPER' }).getAttribute('aria-description')).toBe('REAPER is already running.');
    let answer: (value: typeof current) => void = () => undefined;
    vi.spyOn(api, 'dawChoice').mockReturnValue(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    cleanup();
    await act(async () => answer(current));
    expect(toastTexts()).not.toContainEqual(expect.stringContaining('Connected. Answered in'));
  });

  it('links the one .rpp found in the folder, then offers Start REAPER', async () => {
    await renderPage({ api: createMockApi({}, foundSeed), category: 'Recording & DAW' });
    expect(await screen.findByText('REAPER not linked')).toBeTruthy();
    expect(screen.getByText('Alice.rpp is in the project folder.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Link Alice.rpp' }));
    expect(await screen.findByRole('button', { name: 'Start REAPER' })).toBeTruthy();
    expect(screen.getByText('Not running')).toBeTruthy();
  });

  it('asks to choose a file when the folder holds several', async () => {
    const { onLinkDawFile } = await renderPage({
      api: createMockApi({}, { dawChoice: { linkedFile: null, foundFiles: ['Alice.rpp', 'Alice v2.rpp'] }, daw: { connected: false } }),
      category: 'Recording & DAW',
    });
    expect(await screen.findByText(/2 REAPER project files are in the project folder/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Link / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a project file' }));
    expect(onLinkDawFile).toHaveBeenCalled();
  });

  it('Start REAPER launches the linked project and says where', async () => {
    const api = createMockApi({}, { dawChoice: { linkedFile: 'Alice.rpp', bridge: false }, daw: { connected: false } });
    const launch = vi.spyOn(api, 'launchDaw');
    const { notify } = await renderPage({ api, category: 'Recording & DAW' });
    fireEvent.click(await screen.findByRole('button', { name: 'Start REAPER' }));
    await waitFor(() => expect(launch).toHaveBeenCalled());
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Started REAPER/)));
  });

  it('says REAPER was not found, offers to get it, and Check again reads the host', async () => {
    const api = createMockApi({}, { dawChoice: { linkedFile: null, foundFiles: [], reaperInstalled: false, chosen: 'REAPER' }, daw: { connected: false } });
    const read = vi.spyOn(api, 'dawChoice');
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await screen.findByText('Not found')).toBeTruthy();
    expect(screen.getAllByText(/REAPER was not found on this computer/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Get REAPER' })).toBeTruthy();
    const before = read.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(before));
  });

  it('names no .rpp file under Audacity, and the built-in recorder can be chosen with nothing to turn on', async () => {
    await renderPage({ api: createMockApi({}, { dawChoice: { chosen: 'Audacity' }, daw: { daw: 'Audacity' } }), category: 'Recording & DAW' });
    await screen.findByRole('group', { name: 'Audacity connection' });
    expect(screen.queryByRole('group', { name: 'Connection' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Audacity connection' }).textContent).not.toMatch(/\.rpp/);
    cleanup();
    await renderPage({ api: createMockApi({}, foundSeed), category: 'Recording & DAW' });
    fireEvent.click(await screen.findByRole('radio', { name: /^Built-in recorder/ }));
    // No REAPER file is linked, so the choice is taken at once; nothing refuses it.
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Built-in recorder/ }).getAttribute('aria-checked')).toBe('true'));
    expect(document.body.textContent).not.toMatch(/experimental/i);
  });

  it('words the Recording tool rows for the chosen DAW: Capabilities is for every DAW and the REAPER-only rows are not shown under Audacity', async () => {
    const audacity = createMockApi({}, { dawChoice: { chosen: 'Audacity' }, daw: { daw: 'Audacity' } });
    await renderPage({ api: audacity, category: 'Recording & DAW' });
    await screen.findByRole('group', { name: 'Audacity connection' });
    expect(row('daw.reaperPath')).toBeFalsy();
    expect(row('daw.autoLauncher')).toBeFalsy();
    expect(document.body.textContent).not.toMatch(/experimental/i);
    cleanup();
    await renderPage({ api: createMockApi(), category: 'Recording & DAW', advanced: true });
    expect(row('daw.reaperPath')).toBeTruthy();
    expect(row('daw.autoLauncher')).toBeTruthy();
    expect(row('daw.experimental')).toBeFalsy();
    expect(document.body.textContent).not.toMatch(/experimental/i);
  });

  it('the rows follow the recorder chosen here: REAPER-only rows go when Audacity is chosen and come back with REAPER', async () => {
    await renderPage({ api: createMockApi({}, { daw: {} }), category: 'Recording & DAW', advanced: true });
    await screen.findByText('REAPER linked');
    expect(row('daw.reaperPath')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /^Audacity/ }));
    await waitFor(() => expect(row('daw.reaperPath')).toBeFalsy());
    expect(row('daw.autoLauncher')).toBeFalsy();
    fireEvent.click(screen.getByRole('radio', { name: /^REAPER\./ }));
    await waitFor(() => expect(row('daw.reaperPath')).toBeTruthy());
  });

  it('keeps text typed in the Audacity backups row while the page reads which tool the project records with (the section is not rebuilt)', async () => {
    const initial = {
      dawChoice: { chosen: 'Audacity' as const },
      daw: { daw: 'Audacity' as const, connected: true },
      audacityLink: { module: 'on' as const, running: true, pipe: 'silent' as const },
    };
    const base = createMockApi({}, initial);
    // The tool read answers late, as it does on a slow machine: the row is already drawn from the launch tool when it arrives.
    const late = async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return base.dawChoice();
    };
    const api = createMockApi({ dawChoice: late }, initial);
    await renderPage({ api, category: 'Recording & DAW' });
    const days = await screen.findByRole('textbox', { name: 'Keep backups for (days)' });
    fireEvent.change(days, { target: { value: 'abc' } });
    // Long enough for the tool read and the capability report to settle: a section rebuilt by either would be a new box with the old text gone.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(days.isConnected).toBe(true);
    expect((screen.getByRole('textbox', { name: 'Keep backups for (days)' }) as HTMLInputElement).value).toBe('abc');
    expect(registry.heldNow().map((held) => held.label)).toEqual(['a backups value that is not a number']);
  });

  it('shows no launcher steps and no bridge line while the bridge is fine; the "?" on Record with says nothing needs setting up', async () => {
    const launcher = `C:\\Apps\\${brand.name}\\launcher.lua`;
    const base = await createMockApi().bootstrap();
    const api = createMockApi({
      bootstrap: async () => ({ ...base, runtime: { ...base.runtime, Reaper: { ...base.runtime.Reaper!, launcherPath: launcher } } }),
    });
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await screen.findByRole('radio', { name: /^REAPER/ })).toBeTruthy();
    expect(screen.queryByText(/keeps its bridge in REAPER/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /About Record with/i }));
    expect(await screen.findByText(/nothing to set up in REAPER/)).toBeTruthy();
    expect(screen.queryByText('REAPER launcher script')).toBeNull();
    expect(screen.queryByText(launcher)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy path' })).toBeNull();
  });

  it('while the app opens REAPER the card says so; a start that never answered shows the host sentence', async () => {
    await renderPage({
      api: createMockApi({}, { dawChoice: { linkedFile: 'Alice.rpp', bridge: false, starting: true }, daw: { connected: false } }),
      category: 'Recording & DAW',
    });
    expect(await screen.findByText('Starting REAPER')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start REAPER' }).getAttribute('aria-description')).toBe('REAPER is starting.');
    fireEvent.click(screen.getByRole('button', { name: 'About this connection' }));
    expect(await screen.findByText(/The app opened REAPER and connects on its own once REAPER has the project open\. Opened \d+ s ago\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Open REAPER; the app connects/);
  });

  it('a bridge problem is a toast, and a badge in the card keeps the host sentence', async () => {
    await renderPage({
      api: createMockApi(
        {},
        {
          dawChoice: { linkedFile: 'Alice.rpp', bridge: false, bridgeProblem: 'The app opened REAPER, but REAPER’s bridge has not answered.' },
          daw: { connected: false },
        },
      ),
      category: 'Recording & DAW',
    });
    await findToast('The app opened REAPER, but REAPER’s bridge has not answered.');
    fireEvent.click(await screen.findByRole('button', { name: 'What is wrong with the bridge' }));
    expect(screen.getAllByText('The app opened REAPER, but REAPER’s bridge has not answered.').length).toBeGreaterThan(0);
  });

  it('Keep REAPER in the confirm leaves the project on REAPER', async () => {
    const api = createMockApi({}, { daw: {} });
    const choose = vi.spyOn(api, 'dawChoose');
    await renderPage({ api, category: 'Recording & DAW' });
    fireEvent.click(await screen.findByRole('radio', { name: /^Built-in recorder/ }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Stop recording with REAPER?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep REAPER' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(choose).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /^REAPER\./ }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('Recording & DAW: Microphone', () => {
  const builtin = () => createMockApi({}, { recording: { engine: 'builtin' } });

  it('lists the input devices and saves the one chosen with the built-in recorder', async () => {
    const api = builtin();
    const save = vi.spyOn(api, 'saveSettings');
    const { devices } = await api.teleprompterDevices();
    expect(devices.length).toBeGreaterThan(0);
    await renderPage({ api, category: 'Recording & DAW' });
    const select = await within(row('daw.mic')).findByRole('combobox', { name: 'Microphone' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Automatic', ...devices.map((device) => device.name)]);
    fireEvent.change(select, { target: { value: devices[0]!.name } });
    await waitFor(() => expect(save).toHaveBeenCalledWith('Teleprompter', 'global', { input_device: devices[0]!.name }));
    await waitFor(() => expect(within(row('daw.mic')).getByText('Saved')).toBeTruthy());
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('Teleprompter', 'global', { input_device: null }));
  });

  it('with a DAW shows its own input read-only, and nothing has to be set', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    const [first] = (await api.teleprompterDevices()).devices;
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await within(row('daw.mic')).findByText(first!.name)).toBeTruthy();
    expect(within(row('daw.mic')).getByText(/Same as REAPER/)).toBeTruthy();
    expect(within(row('daw.mic')).getByText(`REAPER records from ${first!.name} · Input 1.`)).toBeTruthy();
    expect(within(row('daw.mic')).getByText('REAPER plays on Speakers (Realtek(R) Audio).')).toBeTruthy();
    expect(within(row('daw.mic')).queryByRole('combobox')).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('Choose a different one keeps the narrator’s microphone over the DAW’s, and Use REAPER’s input goes back', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api, category: 'Recording & DAW' });
    fireEvent.click(await within(row('daw.mic')).findByRole('button', { name: 'Choose a different one' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('Teleprompter', 'global', { input_source: 'chosen' }));
    expect(await within(row('daw.mic')).findByRole('combobox', { name: 'Microphone' })).toBeTruthy();
    expect(within(row('daw.mic')).getByText("Your choice, kept over REAPER's input in the Booth.")).toBeTruthy();
    fireEvent.click(within(row('daw.mic')).getByRole('button', { name: "Use REAPER's input" }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('Teleprompter', 'global', { input_source: null }));
    expect(await within(row('daw.mic')).findByText(/Same as REAPER/)).toBeTruthy();
  });

  it('when the DAW’s input fits several microphones, says so with one button each', async () => {
    const api = createMockApi({}, { reaperInput: 'uncertain' });
    const save = vi.spyOn(api, 'saveSettings');
    const { devices } = await api.teleprompterDevices();
    await renderPage({ api, category: 'Recording & DAW' });
    const group = await within(row('daw.mic')).findByRole('group', { name: 'Which microphone REAPER records from' });
    fireEvent.click(within(group).getByRole('button', { name: devices[1]!.name }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('Teleprompter', 'global', { input_device: devices[1]!.name }));
  });

  it('with Audacity says it cannot report its input and offers the picker, with no ask-again', async () => {
    const api = createMockApi({}, { reaperInput: 'daw_cannot_report' });
    await renderPage({ api, category: 'Recording & DAW' });
    expect(await within(row('daw.mic')).findByText(/Audacity cannot report which microphone it records from/)).toBeTruthy();
    expect(within(row('daw.mic')).getByRole('combobox', { name: 'Microphone' })).toBeTruthy();
    expect(within(row('daw.mic')).queryByRole('button', { name: /again/ })).toBeNull();
  });

  it('keeps a free-text box when the devices cannot be listed, so the setting is never out of reach', async () => {
    const api = createMockApi({}, { teleprompterDevices: [], recording: { engine: 'builtin' } });
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api, category: 'Recording & DAW' });
    const box = await within(row('daw.mic')).findByRole('textbox');
    await userEvent.type(box, 'Studio USB{Enter}');
    await waitFor(() => expect(save).toHaveBeenCalledWith('Teleprompter', 'global', { input_device: 'Studio USB' }));
    expect(within(row('daw.mic')).getByText(/No microphone is listed/)).toBeTruthy();
  });

  it('says why the list could not be read and still offers the text box', async () => {
    fakeClock();
    const api = createMockApi(
      { teleprompterDevices: async () => ({ devices: [], error: 'audio service is not running' }) },
      { recording: { engine: 'builtin' } },
    );
    await renderPage({ api, category: 'Recording & DAW' });
    await failTwiceMore();
    expect((await findToast(/audio service is not running/)).action).toBeUndefined();
    expect(within(row('daw.mic')).queryByText(/audio service/)).toBeNull();
    expect(within(row('daw.mic')).getByRole('textbox')).toBeTruthy();
  });

  // The recording tool's answer and the device list both fail and then work, which swaps the whole row.
  const dawThatComesBack = () => {
    const base = createMockApi();
    const state = { failing: true };
    const api = createMockApi({
      teleprompterDevices: async () => (state.failing ? { devices: [], error: 'audio service is not running' } : base.teleprompterDevices()),
      teleprompterReaperInput: async (id: string) => {
        if (state.failing) throw new Error('no answer');
        return base.teleprompterReaperInput(id);
      },
    });
    return { api, state };
  };
  const readAgain = () => act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));

  it('keeps a name being typed when the recording tool’s own answer arrives', async () => {
    fakeClock();
    const { api, state } = dawThatComesBack();
    await renderPage({ api, category: 'Recording & DAW' });
    const box = await within(row('daw.mic')).findByRole('textbox');
    await userEvent.type(box, 'Focusrite');
    state.failing = false;
    await readAgain();
    await readAgain();
    expect(within(row('daw.mic')).getByRole('textbox')).toBe(box);
    expect(document.activeElement).toBe(box);
  });

  it('keeps the keyboard in the row when a read of its own swaps it under a focused button', async () => {
    fakeClock();
    const { api, state } = dawThatComesBack();
    await renderPage({ api, category: 'Recording & DAW' });
    const button = await within(row('daw.mic')).findByRole('button', { name: 'Refresh the list' });
    await act(async () => button.focus());
    state.failing = false;
    await readAgain();
    await readAgain();
    await waitFor(() => expect(within(row('daw.mic')).queryByRole('textbox')).toBeNull());
    // Not on a button that changes a setting: the next Enter would change it.
    expect(document.activeElement).toBe(within(row('daw.mic')).getByRole('button', { name: 'Ask REAPER again' }));
  });

  it('keeps a name being typed through the reads the app makes by itself, and shows the list once the box is left', async () => {
    fakeClock();
    let failing = true;
    const devices = vi.fn(async () => (failing ? { devices: [], error: 'audio service is not running' } : createMockApi().teleprompterDevices()));
    await renderPage({ api: createMockApi({ teleprompterDevices: devices }, { recording: { engine: 'builtin' } }), category: 'Recording & DAW' });
    const box = await within(row('daw.mic')).findByRole('textbox');
    await userEvent.type(box, 'Focusrite');
    await failTwiceMore();
    expect(within(row('daw.mic')).getByRole('textbox')).toBe(box);
    expect((box as HTMLInputElement).value).toBe('Focusrite');
    failing = false;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(within(row('daw.mic')).getByRole('textbox')).toBe(box);
    expect(document.activeElement).toBe(box);
    fireEvent.blur(box);
    expect(await within(row('daw.mic')).findByRole('combobox', { name: 'Microphone' })).toBeTruthy();
  });

  it('says REAPER’s microphone is not known when it cannot be asked, and says it once', async () => {
    fakeClock();
    const api = createMockApi({
      teleprompterReaperInput: async () => {
        throw new Error('no answer');
      },
    });
    await renderPage({ api, category: 'Recording & DAW' });
    await failTwiceMore();
    await findToast('The microphone REAPER records from could not be read');
    expect(within(row('daw.mic')).getByText('REAPER’s microphone is not known.')).toBeTruthy();
    clearToasts();
    fireEvent.click(within(row('daw.mic')).getByRole('button', { name: 'Ask REAPER again' }));
    expect(toastTexts()).toEqual([]);
  });
});

describe('Recording & DAW: REAPER program', () => {
  it('refuses a value that is not the path to reaper.exe, keeps the old value and says why', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api, category: 'Recording & DAW', advanced: true });
    const box = within(row('daw.reaperPath')).getByRole('textbox');
    await userEvent.type(box, 'notepad.exe{Enter}');
    expect(
      await within(row('daw.reaperPath')).findByText('This is not the path to reaper.exe. Use the full path, such as C:\\Program Files\\REAPER\\reaper.exe.'),
    ).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    await userEvent.clear(box);
    await userEvent.type(box, 'D:\\Audio\\REAPER\\reaper.exe{Enter}');
    await waitFor(() => expect(save).toHaveBeenCalledWith('DAW', 'global', { reaper_path: 'D:\\Audio\\REAPER\\reaper.exe' }));
    await waitFor(() => expect(within(row('daw.reaperPath')).queryByText(/not the path/)).toBeNull());
  });
});

// Alignment audit (R3SE1-4, XSE2-8): the Microphone select is the settings' field width with Refresh under it, not beside it.
describe('Recording & DAW: Microphone layout', () => {
  it('draws the select at the field width and Refresh on its own line under it', async () => {
    await renderPage({ api: createMockApi({}, { recording: { engine: 'builtin' } }), category: 'Recording & DAW' });
    const select = await within(row('daw.mic')).findByRole('combobox', { name: 'Microphone' });
    expect(select.className).toContain('w-80');
    const refresh = within(row('daw.mic')).getByRole('button', { name: 'Refresh the list' });
    expect(refresh.parentElement).not.toBe(select.parentElement);
  });
});

// Alignment audit (R3SE2-19): with the settings unreadable the Microphone row keeps a control, off like the rest, not an empty column.
describe('Recording & DAW: Microphone, settings unreadable', () => {
  it('draws the picker switched off', async () => {
    fakeClock();
    const api = createMockApi();
    api.settingsForScope = async () => {
      throw new Error('the settings file is damaged');
    };
    await renderPage({ api, category: 'Recording & DAW' });
    await failTwiceMore();
    await findToast('Your settings could not be read.');
    const select = await within(row('daw.mic')).findByRole('combobox', { name: 'Microphone' });
    expect((select as HTMLSelectElement).disabled).toBe(true);
  });
});

// Alignment audit (XSE2-4, XSE2-6, XSE2-7, R4SE2-11, R3SE2-14).
describe('Recording & DAW: layout', () => {
  it('draws the connection card on the card surface with its buttons in one row, Test connection last', async () => {
    await renderPage({ category: 'Recording & DAW' });
    const card = await screen.findByRole('group', { name: 'Connection' });
    expect(card.style.background).toBe('var(--surface)');
    const test = within(card).getByRole('button', { name: 'Test connection' });
    const buttons = [...test.parentElement!.querySelectorAll('button')];
    expect(buttons.at(-1)).toBe(test);
    expect(buttons.length).toBeGreaterThan(1);
  });
});

/** The Capabilities row (App & updates) and the dialog its button opens: the one capability reference, as the audio engine panel opens it too. */
async function openCapabilities(api: NarrationApi) {
  await renderPage({ api, category: 'App & updates' });
  const line = row('daw.capabilities');
  await userEvent.click(await within(line).findByRole('button', { name: 'See what each tool can do' }));
  return { line, dialog: await screen.findByRole('dialog', { name: /^What .* can do$/ }) };
}

describe('App & updates: Capabilities', () => {
  it('says in one line how much the linked tool does now, and holds no table until it is opened', async () => {
    await renderPage({ category: 'App & updates' });
    const line = row('daw.capabilities');
    expect(await within(line).findByText(/^REAPER does \d+ of 43 things the app asks of it now\.$/)).toBeTruthy();
    expect(within(line).queryByRole('table')).toBeNull();
    // Recording & DAW no longer carries it.
    cleanup();
    await renderPage({ category: 'Recording & DAW', advanced: true });
    expect(row('daw.capabilities')).toBeFalsy();
  });

  it('lists every capability with what it is for, which tools do it and what the tool reports now, in the host’s words, with no setting', async () => {
    const api = createMockApi({}, { daw: { connected: false } });
    const { dialog } = await openCapabilities(api);
    const table = await within(dialog).findByRole('table', { name: 'What the recording tools can do' });
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(DAW_CAPABILITIES.length + 1));
    expect([...table.querySelectorAll('col')].map((col) => col.style.width)).toEqual(['', '7rem', '7rem', '7rem', '7rem', '10rem']);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual([
      'What',
      expect.stringMatching(/^REAPER/),
      expect.stringMatching(/^Audacity 3/),
      expect.stringMatching(/^Audacity 4/),
      expect.stringMatching(/^Built-in/),
      expect.stringMatching(/^Now in /),
    ]);
    const report = await api.dawCapabilities();
    const recordRow = within(table).getByText('Record').closest('tr')!;
    expect(within(recordRow).getByText('Arms a chapter’s track and starts and stops recording on it.')).toBeTruthy();
    expect(within(recordRow).getByText('Used by Booth')).toBeTruthy();
    expect(within(recordRow).getByText('Unavailable')).toBeTruthy();
    expect(within(recordRow).getByText(report.capabilities.record!.message!)).toBeTruthy();
    // Built-in is the one other tool that records; Audacity 4 has no scripting pipe.
    expect(within(recordRow).getAllByText('Yes')).toHaveLength(2);
    expect(within(recordRow).getAllByText('No')).toHaveLength(1);
    expect(within(recordRow).getAllByText('Not yet')).toHaveLength(1);
    expect(within(recordRow).getByText('Used by Booth')).toBeTruthy();
    expect(within(recordRow).queryByRole('combobox')).toBeNull();
    expect(dialog.textContent).not.toMatch(/experimental/i);
  });

  it('follows the host’s live report and offers Retry when the first read fails', async () => {
    let fail = true;
    const base = createMockApi({}, {});
    const api = createMockApi({
      subscribeDawCapabilities: () => () => undefined,
      dawCapabilities: async () => {
        if (fail) throw new Error('bridge unreadable');
        return base.dawCapabilities();
      },
    });
    const { dialog } = await openCapabilities(api);
    expect(await within(dialog).findByText(/bridge unreadable/)).toBeTruthy();
    // The static columns still draw while the live one cannot.
    expect(within(dialog).getAllByText('Yes').length).toBeGreaterThan(0);
    fail = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(dialog).queryByText(/bridge unreadable/)).toBeNull());
    expect(within(dialog).getAllByText(/Available|Unavailable/).length).toBeGreaterThan(0);
  });

  it('keeps focus on Retry when the read fails again and closes back to the button', async () => {
    const dawCapabilities = vi.fn<() => Promise<DawCapabilities>>(async () => {
      throw new Error('bridge unreadable');
    });
    const api = createMockApi({ subscribeDawCapabilities: () => () => undefined, dawCapabilities });
    const { line, dialog } = await openCapabilities(api);
    await within(dialog).findByText(/bridge unreadable/);
    const retry = within(dialog).getByRole('button', { name: 'Retry' });
    const reads = dawCapabilities.mock.calls.length;
    await userEvent.click(retry);
    await waitFor(() => expect(dawCapabilities.mock.calls.length).toBeGreaterThan(reads));
    expect(document.activeElement).toBe(retry);
    // A read that then succeeds takes the error line, and the Retry in it, away: focus stays in the dialog, never on <body>.
    const base = createMockApi({}, {});
    dawCapabilities.mockImplementation(async () => base.dawCapabilities());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(within(dialog).queryByText(/bridge unreadable/)).toBeNull());
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^What .* can do$/ })).toBeNull());
    expect(document.activeElement).toBe(within(line).getByRole('button', { name: 'See what each tool can do' }));
  });
});

describe('Voice & pronunciation', () => {
  it('switches the definition source and saves it for every project', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api, category: 'Voice & pronunciation' });
    expect((await screen.findByRole('radio', { name: /^Web page/ })).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /^Local dictionary/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('Script', 'global', { definition_source: 'local' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Local dictionary/ }).getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(screen.getByRole('radio', { name: /^Online service/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('Script', 'global', { definition_source: 'api' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Web page/ }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('Script', 'global', { definition_source: null }));
  });

  // Alignment audit (XSE2-15, XSE2-16): each option's badge and button keep a cell at the right; the key's note is the row's note size.
  it('keeps each definition source badge in a cell at the right of its radio', async () => {
    await renderPage({ category: 'Voice & pronunciation' });
    const local = await screen.findByRole('radio', { name: /^Local dictionary/ });
    const option = local.closest('[class*="grid-cols-[minmax(0,1fr)_auto]"]');
    expect(option).toBeTruthy();
    expect(option!.lastElementChild!.className).toContain('justify-end');
  });

  it('shows the local dictionary as installed or not, and removes then downloads it', async () => {
    const api = createMockApi();
    const { notify } = await renderPage({ api, category: 'Voice & pronunciation' });
    const local = row('voice.dict');
    expect(await within(local).findByText('Installed')).toBeTruthy();
    fireEvent.click(within(local).getByRole('button', { name: 'Remove the local dictionary' }));
    expect(await within(local).findByText('Not installed')).toBeTruthy();
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Local dictionary removed.'));
    fireEvent.click(within(local).getByRole('button', { name: 'Download the local dictionary' }));
    expect(await within(local).findByText('Installed', {}, { timeout: 5000 })).toBeTruthy();
    // The row can read Installed a tick before the toast is raised, so wait for the toast too.
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Local dictionary downloaded.'));
  });

  it('starts without the dictionary when the host has none installed', async () => {
    await renderPage({ api: createMockApi({}, { dictionary: 'missing' }), category: 'Voice & pronunciation' });
    expect(await within(row('voice.dict')).findByText('Not installed')).toBeTruthy();
    expect(within(row('voice.dict')).getByRole('button', { name: 'Download the local dictionary' })).toBeTruthy();
  });

  it('shows the online service as online, offline, or without a key', async () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    const api = createMockApi();
    await renderPage({ api, category: 'Voice & pronunciation' });
    await within(row('voice.dict')).findByText('No key saved');
    cleanup();
    await api.pronunciationOnlineKeySet('abcdef123456');
    await renderPage({ api, category: 'Voice & pronunciation' });
    expect(await within(row('voice.dict')).findByText('Online')).toBeTruthy();
    cleanup();
    online.mockReturnValue(false);
    await renderPage({ api, category: 'Voice & pronunciation' });
    expect(await within(row('voice.dict')).findByText('Offline')).toBeTruthy();
  });

  it('keeps the Merriam-Webster key apart: saved masked, tested and removable, and the service state follows', async () => {
    const api = createMockApi();
    await renderPage({ api, category: 'Voice & pronunciation', advanced: true });
    const key = row('voice.mwKey');
    const box = await within(key).findByLabelText('Merriam-Webster key');
    expect((box as HTMLInputElement).type).toBe('password');
    fireEvent.change(box, { target: { value: 'abcdef123456' } });
    fireEvent.click(within(key).getByRole('button', { name: 'Save key' }));
    expect(await within(key).findByText('Key saved')).toBeTruthy();
    expect(screen.queryByDisplayValue('abcdef123456')).toBeNull();
    await waitFor(() => expect(within(row('voice.dict')).getByText('Online')).toBeTruthy());
    fireEvent.click(within(key).getByRole('button', { name: 'Test key' }));
    expect(await within(key).findByText('The key works.')).toBeTruthy();
    fireEvent.click(within(key).getByRole('button', { name: 'Remove key' }));
    expect(await within(key).findByLabelText('Merriam-Webster key')).toBeTruthy();
    await waitFor(() => expect(within(row('voice.dict')).getByText('No key saved')).toBeTruthy());
  });

  // holder: settings/controls/MwKeyBody.tsx
  it('the pasted key renders clean once the registry has saved it (the holder contract)', async () => {
    await renderPage({ category: 'Voice & pronunciation', advanced: true });
    const key = row('voice.mwKey');
    fireEvent.change(await within(key).findByLabelText('Merriam-Webster key'), { target: { value: 'abcdef123456' } });
    await expectHolderCleanAfterSave(() => registry.save());
    expect(registry.heldNow()).toEqual([]);
  });

  it("shows the host's sentence for a key it refuses, and tests offline without sending", async () => {
    await renderPage({ category: 'Voice & pronunciation', advanced: true });
    const key = row('voice.mwKey');
    fireEvent.change(await within(key).findByLabelText('Merriam-Webster key'), { target: { value: 'x' } });
    fireEvent.click(within(key).getByRole('button', { name: 'Save key' }));
    await findToast(/The key was not saved: .*does not look like a Merriam-Webster key/);
    expect(within(key).getByLabelText('Merriam-Webster key').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('Delivery', () => {
  it('changes this project’s delivery profile and shows the limits of the chosen one', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const select = vi.spyOn(api, 'deliverySelectProfile');
    await renderPage({ api, category: 'Delivery' });
    const profile = row('delivery.profile');
    const box = await within(profile).findByRole('combobox', { name: 'Delivery profile' });
    const limits = within(profile).getByLabelText('Limits of this profile');
    expect(limits.textContent).toContain('RMS');
    const acx = within(box)
      .getAllByRole('option')
      .find((option) => option.textContent?.startsWith('ACX'))!;
    fireEvent.change(box, { target: { value: (acx as HTMLOptionElement).value } });
    await waitFor(() => expect(select).toHaveBeenCalledWith('project', 'acx', '2026-09'));
    await waitFor(() =>
      expect((within(profile).getByRole('combobox', { name: 'Delivery profile' }) as HTMLSelectElement).value).toBe((acx as HTMLOptionElement).value),
    );
    expect(within(profile).getByLabelText('Limits of this profile').textContent).toContain('−23 to −18 dBFS');
  });

  it('sets the default profile for new projects', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const select = vi.spyOn(api, 'deliverySelectProfile');
    const { notify } = await renderPage({ api, category: 'Delivery' });
    const box = await within(row('delivery.default')).findByRole('combobox', { name: 'Default profile for new projects' });
    const custom = within(box)
      .getAllByRole('option')
      .find((option) => option.textContent?.includes('custom'))!;
    fireEvent.change(box, { target: { value: (custom as HTMLOptionElement).value } });
    await waitFor(() => expect(select).toHaveBeenCalledWith('global', expect.any(String), ''));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^The Global default is now /)));
  });

  // A profile named in Arabic and Latin: the toast draws it left to right, as the select's option and the list row do, so the Global default toast has the isolate the Duplicate, Saved and Deleted toasts have (#4129).
  it('names a custom profile with an Arabic and Latin name left to right in the Global default toast', async () => {
    const arabic = '\u0645\u0644\u0641 ACX \u0662 (September 2026)';
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const real = api.deliveryProfiles.bind(api);
    vi.spyOn(api, 'deliveryProfiles').mockImplementation(async () => {
      const state = await real();
      return { ...state, profiles: state.profiles.map((profile) => (profile.builtIn ? profile : { ...profile, name: arabic })) };
    });
    const { notify } = await renderPage({ api, category: 'Delivery' });
    const box = await within(row('delivery.default')).findByRole('combobox', { name: 'Default profile for new projects' });
    const custom = within(box)
      .getAllByRole('option')
      .find((option) => option.textContent?.includes(arabic))!;
    fireEvent.change(box, { target: { value: (custom as HTMLOptionElement).value } });
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^The Global default is now \u2066[^\u2069]*\u2069\.$/)));
  });

  it('lists the custom profiles and duplicates, edits and deletes one', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const { notify } = await renderPage({ api, category: 'Delivery', advanced: true });
    const list = row('delivery.custom');
    const name = 'My ACX, tighter peak';
    expect(await within(list).findByText(name)).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: `Duplicate ${name}` }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Duplicated as /));

    fireEvent.click(within(list).getByRole('button', { name: `Edit ${name}` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(within(list).getByRole('button', { name: `Delete ${name}` }));
    const ask = await screen.findByRole('alertdialog', { name: `Delete "${name}"?` });
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(within(list).queryByText(name)).toBeNull());
    expect(notify).toHaveBeenCalledWith(`Deleted "${name}".`);
  });

  // Alignment audit (XSE1-9, XSE1-8): a custom profile's three buttons are one group at the right, and the editor centres every cell.
  it('keeps the three profile buttons as one group beside the name, and the editor centres its cells', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    await renderPage({ api, category: 'Delivery', advanced: true });
    const list = row('delivery.custom');
    const name = 'My ACX, tighter peak';
    await within(list).findByText(name);
    const item = within(list).getByRole('listitem');
    expect(item.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    const del = within(item).getByRole('button', { name: `Delete ${name}` });
    expect(
      within(item)
        .getByRole('button', { name: `Edit ${name}` })
        .closest('span.flex-none'),
    ).toBe(del.closest('span.flex-none'));
    fireEvent.click(within(list).getByRole('button', { name: `Edit ${name}` }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('table').querySelector('td.align-top')).toBeNull();
  });

  it('says there are no custom profiles and offers to duplicate the built-in one', async () => {
    const api = createMockApi();
    await renderPage({ api, category: 'Delivery', advanced: true });
    const list = row('delivery.custom');
    expect(await within(list).findByText(/No custom profiles/)).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Duplicate ACX' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    // The project's and the default's rows read the profiles again, so the new copy is a choice there too.
    const box = within(row('delivery.default')).getByRole('combobox', { name: 'Default profile for new projects' });
    await waitFor(() => expect(within(box).getAllByRole('option')).toHaveLength(2));
  });
});
