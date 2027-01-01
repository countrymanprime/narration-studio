// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import { defaultKeymap } from '../../../input/keymap';
import type { NarrationApi, TeleprompterEvent } from '../../../types';
import { TEXT_PREFS_STORAGE_KEY } from '../../script/page/tools/text/readerText';
import { BOOTH_SIZE_STORAGE_KEY } from '../page/boothSize';
import { useTextChoices } from '../page/useTextChoices';
import { BoothFooter } from './BoothFooter';
import { BoothTop } from './BoothTop';
import type { ListenProps } from './LevelsMenu';
import { readerColumn } from '../../script/page/tools/text/readerText';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Over = Partial<NarrationApi>;

function api(over: Over = {}) {
  let emit: (event: TeleprompterEvent) => void = () => {};
  const unsubscribe = vi.fn();
  const subscribeTeleprompterEvent = vi.fn((cb: (event: TeleprompterEvent) => void) => {
    emit = cb;
    return unsubscribe;
  });
  const teleprompterMeterStart = vi.fn(async () => {});
  const teleprompterMeterStop = vi.fn(async () => {});
  const recorderDevices = vi.fn(async () => ({ devices: [{ name: 'USB Mic' }, { name: 'Line In' }], error: null }));
  const value = createMockApi({ subscribeTeleprompterEvent, teleprompterMeterStart, teleprompterMeterStop, recorderDevices, ...over } as Over);
  return {
    value,
    subscribeTeleprompterEvent,
    unsubscribe,
    teleprompterMeterStart,
    teleprompterMeterStop,
    recorderDevices,
    emit: (e: TeleprompterEvent) => act(() => emit(e)),
  };
}

const mic = { engine: 'builtin' as const, dawName: 'REAPER', reachable: true, device: 'USB Mic', onDevice: vi.fn() };

function footer(a: ReturnType<typeof api>, over: Partial<Parameters<typeof BoothFooter>[0]> = {}) {
  return render(
    <ApiProvider api={a.value}>
      <BoothFooter record={<button>Record</button>} seconds={0} recording={false} mic={mic} roomTone="Room tone −58 dBFS" keymap={defaultKeymap()} {...over} />
    </ApiProvider>,
  );
}

function top(over: Partial<Parameters<typeof BoothTop>[0]> = {}) {
  return render(<BoothTop progress={['¶ 1 of 2', '0% read', '~1:00 of audio left']} recording={false} panelOpen={false} onTogglePanel={() => {}} {...over} />);
}

describe('rec-shows-only-while-recording', () => {
  it('has no Ready chip, and REC only while recording', () => {
    const { rerender } = top();
    expect(screen.queryByText(/ready/i)).toBeNull();
    expect(screen.queryByText('REC')).toBeNull();
    rerender(<BoothTop progress={[]} recording panelOpen={false} onTogglePanel={() => {}} />);
    const pill = screen.getByText('REC');
    expect(pill.style.background).toBe('var(--rec-fill)');
    expect(pill.style.color).toBe('var(--rec-text)');
  });
  it('says only the reading is paused while a take is held (the DAW records on)', () => {
    top({ recording: true, paused: true });
    expect(screen.getByText('REC · reading paused')).toBeTruthy();
  });
});

describe('no-exit-button-on-top', () => {
  it('has no exit button on the top bar; Esc Exit is a reminder in the footer', () => {
    top();
    expect(screen.queryByRole('button', { name: /exit|close|leave/i })).toBeNull();
    cleanup();
    footer(api());
    const keys = screen.getByRole('note', { name: 'Keyboard shortcuts' });
    expect(keys.textContent).toContain('Exit');
    expect(keys.querySelector('button')).toBeNull();
  });
});

describe('the-resume-and-setup-slots', () => {
  it('renders the nodes it is given and nothing when they are absent', () => {
    const { container, rerender } = top();
    expect(container.querySelector('[data-slot]')).toBeNull();
    rerender(
      <BoothTop
        progress={[]}
        recording={false}
        panelOpen={false}
        onTogglePanel={() => {}}
        resume={<button>Resume at ¶ 4</button>}
        setup={<button>REAPER</button>}
      />,
    );
    expect(screen.getByRole('button', { name: 'Resume at ¶ 4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'REAPER' })).toBeTruthy();
  });
  it('shows the progress line', () => {
    top();
    expect(document.getElementById('bprog')?.textContent).toBe('¶ 1 of 20% read~1:00 of audio left');
  });
});

describe('the-side-panel-toggle-and-drawer-width', () => {
  function width(px: number) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: px <= Number(/(\d+)px/.exec(query)?.[1]),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
  }
  it('sets aria-expanded from the panel state and reports a click', async () => {
    const onTogglePanel = vi.fn();
    const { rerender } = top({ onTogglePanel });
    const toggle = screen.getByRole('button', { name: /side panel/i });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    expect(onTogglePanel).toHaveBeenCalledOnce();
    rerender(<BoothTop progress={[]} recording={false} panelOpen onTogglePanel={onTogglePanel} />);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
  it('is a drawer at 1280 and below and a column above', () => {
    width(1280);
    top();
    expect(screen.getByRole('button', { name: /side panel/i }).getAttribute('data-panel')).toBe('drawer');
    cleanup();
    width(1281);
    top();
    expect(screen.getByRole('button', { name: /side panel/i }).getAttribute('data-panel')).toBe('column');
  });
});

describe('the-bars-follow-the-mock-at-narrow-widths', () => {
  it("the top bar wraps (the mock's .btop), so a narrow window puts the progress on its own row instead of over the chapter picker", () => {
    top();
    expect(document.getElementById('bprog')?.parentElement?.className).toContain('flex-wrap');
  });
  it("the meter and the room tone sit at the right of the footer as a chip (the mock's .lvl-inline)", () => {
    footer(api());
    const group = screen.getByRole('group', { name: 'Input' });
    // The footer places the group: its slot is pushed to the right (`ml-auto`), last on the row from 1024 px.
    expect(group.parentElement?.className).toContain('ml-auto');
    expect(screen.getByText('Room tone −58 dBFS').className).toContain('rounded-full');
  });
});

describe('levels-is-an-icon-button-with-a-tooltip', () => {
  it('opens a menu with the microphone choice and the level meter, and leaves the room tone in the footer', async () => {
    footer(api());
    expect(screen.getByText('Room tone −58 dBFS')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Record options' });
    expect(button.textContent).toBe('');
    await userEvent.click(button);
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    expect(menu.textContent).not.toContain('Room tone');
    expect(menu.querySelector('[role="meter"]')).not.toBeNull();
    expect(await screen.findByRole('combobox', { name: 'Microphone' })).toBeTruthy();
  });
});

describe('the-microphone-choice-follows-the-recorder', () => {
  it('says where the microphone is chosen when a DAW picks its own input', async () => {
    const a = api();
    footer(a, { mic: { ...mic, engine: 'daw' } });
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    expect(await screen.findByText('Chosen in REAPER')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(a.recorderDevices).not.toHaveBeenCalled();
  });
  it('offers the host devices with the built-in recorder and reports the choice', async () => {
    const a = api();
    const onDevice = vi.fn();
    footer(a, { mic: { ...mic, onDevice } });
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Microphone' }), 'Line In');
    expect(onDevice).toHaveBeenCalledWith('Line In');
  });
  it('turns the levels off with the capability sentence when the DAW is not running', async () => {
    const a = api();
    footer(a, { mic: { ...mic, engine: 'daw', reachable: false, offReason: 'REAPER is not running' } });
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    expect(await screen.findByText('REAPER is not running')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Record options' }).querySelector('[role="meter"]')?.getAttribute('aria-valuetext')).toBe('silent');
  });
});

describe('the-footer-never-sends-the-narrator-to-the-audio-engine-panel', () => {
  const sentence = '“Chapter 1” has no linked track. Link it to its REAPER track in the audio engine panel.';

  // Removed 'offers the engine panel beside the sentence when the link is what stops Record': the footer no longer links to the panel; the
  // Booth's link chip and dialog (ChapterLinkNotice, boothChapterLink.test.tsx) fix an unlinked chapter now.
  it('shows no panel button beside any sentence', () => {
    footer(api(), { why: sentence });
    expect(screen.queryByRole('button', { name: 'Open the audio engine panel' })).toBeNull();
  });

  // Removed 'shows no panel button when there is no sentence, even if asked': the footer has no way to ask for the panel any more.
});

describe('with-a-daw-levels-names-the-microphone-the-booth-listens-to', () => {
  const two = [{ name: 'USB Mic' }, { name: 'Line In' }];
  const listen = (mic: Partial<ListenProps['mic']>, devices: ListenProps['devices'] = two): ListenProps => ({
    devices,
    mic: { origin: 'daw', candidates: [], dawInput: null, note: null, overridden: false, ...mic },
    onPick: vi.fn(),
    onChooseOverDaw: vi.fn(),
    onFollowDaw: vi.fn(),
  });
  const open = () => userEvent.click(screen.getByRole('button', { name: 'Record options' }));

  it('names the DAW’s own input read-only, with what REAPER records from and plays on, and no picker', async () => {
    footer(api(), {
      mic: {
        ...mic,
        engine: 'daw',
        device: 'Line In',
        listen: listen({ dawInput: 'Focusrite USB ASIO · Mic/Line 1', outputDevice: 'Speakers (Focusrite USB Audio)' }),
      },
    });
    await open();
    expect(await screen.findByText('Line In')).toBeTruthy();
    expect(screen.getByText('Same as REAPER')).toBeTruthy();
    expect(screen.getByText('REAPER records from Focusrite USB ASIO · Mic/Line 1.')).toBeTruthy();
    expect(screen.getByText('REAPER plays on Speakers (Focusrite USB Audio).')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it('chooses a different microphone over the DAW’s', async () => {
    const choice = listen({});
    footer(api(), { mic: { ...mic, engine: 'daw', device: 'Line In', listen: choice } });
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Choose a different one' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Microphone' }), 'USB Mic');
    expect(choice.onChooseOverDaw).toHaveBeenCalledWith('USB Mic');
  });
  it('keeps a narrator’s override as a picker that says so, with the way back', async () => {
    const choice = listen({ origin: 'chosen', overridden: true, dawInput: 'Focusrite USB ASIO' });
    footer(api(), { mic: { ...mic, engine: 'daw', device: 'USB Mic', listen: choice } });
    await open();
    expect(await screen.findByText("Your choice, kept over REAPER's input.")).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Microphone' })).toHaveProperty('value', 'USB Mic');
    await userEvent.click(screen.getByRole('button', { name: "Use REAPER's input" }));
    expect(choice.onFollowDaw).toHaveBeenCalledTimes(1);
  });
  it('says plainly when the DAW’s input fits several microphones, with one button each', async () => {
    const note = 'REAPER records from "Focusrite USB ASIO", which could be any of 2 microphones here. Pick the one REAPER uses.';
    const choice = listen({ origin: 'uncertain', candidates: ['USB Mic', 'Line In'], note });
    footer(api(), { mic: { ...mic, engine: 'daw', device: 'USB Mic', listen: choice } });
    await open();
    expect(await screen.findByText(note)).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Which microphone REAPER records from' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-pressed')),
    ).toEqual(['false', 'false']);
    await userEvent.click(within(group).getByRole('button', { name: 'Line In' }));
    expect(choice.onPick).toHaveBeenCalledWith('Line In');
  });
  it('marks the candidate picked once the DAW’s input is settled', async () => {
    footer(api(), { mic: { ...mic, engine: 'daw', device: 'Line In', listen: listen({ candidates: ['USB Mic', 'Line In'] }) } });
    await open();
    const group = await screen.findByRole('group', { name: 'Which microphone REAPER records from' });
    expect(within(group).getByRole('button', { name: 'Line In' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('offers the listed microphones with the host’s sentence when the DAW could not say, and reports the choice', async () => {
    const note = 'REAPER did not say which input device it has open. Choose the microphone in Record options.';
    const choice = listen({ origin: 'first', note }, [{ name: 'USB Mic' }]);
    footer(api(), { mic: { ...mic, engine: 'daw', device: 'USB Mic', listen: choice } });
    await open();
    expect(await screen.findByText(note)).toBeTruthy();
    expect(screen.getByText(/The first microphone listed, until you choose one/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Microphone' }), 'USB Mic');
    expect(choice.onPick).toHaveBeenCalledWith('USB Mic');
  });
  it('says Audacity cannot report its input and leaves the picker', async () => {
    const note = 'Audacity cannot report which microphone it records from, so the Booth listens to the one chosen in Record options.';
    footer(api(), { mic: { ...mic, engine: 'daw', dawName: 'Audacity', device: 'USB Mic', listen: listen({ origin: 'chosen', note }) } });
    await open();
    expect(await screen.findByText(note)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Microphone' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose a different one' })).toBeNull();
  });
  it('says no microphone was found when none is listed', async () => {
    footer(api(), { mic: { ...mic, engine: 'daw', device: '', listen: listen({ origin: 'none' }, []) } });
    await open();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'No microphone found');
  });
});

describe('levels-are-read-without-a-second-capture', () => {
  it('subscribes once, holds the microphone for as long as the footer shows (menu open or not), and stops on unmount', async () => {
    const a = api();
    const { unmount } = footer(a);
    expect(a.subscribeTeleprompterEvent).toHaveBeenCalledTimes(1);
    // The meter beside the room tone follows the microphone without the Levels menu being opened.
    await waitFor(() => expect(a.teleprompterMeterStart).toHaveBeenCalledWith('USB Mic'));
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    await userEvent.keyboard('{Escape}');
    expect(a.teleprompterMeterStart).toHaveBeenCalledTimes(1);
    expect(a.teleprompterMeterStop).not.toHaveBeenCalled();
    expect(a.subscribeTeleprompterEvent).toHaveBeenCalledTimes(1);
    unmount();
    expect(a.teleprompterMeterStop).toHaveBeenCalled();
    expect(a.unsubscribe).toHaveBeenCalled();
  });
  it('starts no second capture while a take runs, and reads the take’s own levels', async () => {
    const a = api();
    footer(a, { recording: true });
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    a.emit({ type: 'level', peak: -12, rms: -20 } as TeleprompterEvent);
    expect(a.teleprompterMeterStart).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByRole('meter')[0].getAttribute('aria-valuenow')).toBe('-20'));
  });
});

describe('the-footer-hints-come-from-the-catalogue', () => {
  it('draws the catalogue hints with the right-click extra, and the timer', () => {
    footer(api(), { seconds: 402 });
    const keys = screen.getByRole('note', { name: 'Keyboard shortcuts' });
    for (const label of ['Record / stop', 'Phrase', 'Word', 'Full screen', 'Exit']) expect(keys.textContent).toContain(label);
    expect(keys.textContent).not.toContain('Next pickup');
    expect(document.getElementById('btimer')?.textContent).toBe('06:42');
  });
  it('adds Next pickup in a pickup session', () => {
    footer(api(), { pickupSession: true });
    expect(screen.getByRole('note', { name: 'Keyboard shortcuts' }).textContent).toContain('Next pickup');
  });
});

describe('the text popover', () => {
  // The bar with the page's own text choices, so a change lands where the page reads it.
  function WithChoices() {
    const text = useTextChoices();
    return (
      <>
        <BoothTop
          progress={[]}
          recording={false}
          panelOpen={false}
          onTogglePanel={() => {}}
          text={{ font: text.font, size: text.size, width: text.width, onFont: text.setFont, onSize: text.setSize, onWidth: text.setWidth }}
        />
        <span data-testid="shown">{`${text.size}px ${text.fontFamily}`}</span>
        <span data-testid="column">{text.column}</span>
      </>
    );
  }

  it('the text popover writes the reader font and the Booth size', async () => {
    window.localStorage.setItem(TEXT_PREFS_STORAGE_KEY, JSON.stringify({ font: 'Georgia', size: 18, spacing: 1.6, width: 48 }));
    render(<WithChoices />);
    await userEvent.click(screen.getByRole('button', { name: 'Text settings' }));
    const size = await screen.findByRole('slider', { name: 'Size' });
    expect([size.getAttribute('min'), size.getAttribute('max'), size.getAttribute('step')]).toEqual(['24', '72', '4']);
    expect(screen.getByText('40 px')).toBeTruthy();
    fireEvent.keyDown(size, { key: 'ArrowRight' });
    expect(screen.getByText('44 px')).toBeTruthy();
    expect(window.localStorage.getItem(BOOTH_SIZE_STORAGE_KEY)).toBe('44');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Font' }), 'Verdana');
    // The reader font is the Script's saved choice: its other text choices are kept.
    expect(JSON.parse(window.localStorage.getItem(TEXT_PREFS_STORAGE_KEY)!)).toEqual({ font: 'Verdana', size: 18, spacing: 1.6, width: 48 });
    expect(screen.getByTestId('shown').textContent).toBe('44px Verdana, Geneva, sans-serif');
  });

  it('the column width is the Reader text column width, Narrow to Full, saved with the other choices', async () => {
    window.localStorage.setItem(TEXT_PREFS_STORAGE_KEY, JSON.stringify({ font: 'Georgia', size: 18, spacing: 1.6, width: 64 }));
    render(<WithChoices />);
    // The Script's own setting and unit: Medium is 64 characters a line on both pages.
    expect(screen.getByTestId('column').textContent).toBe(readerColumn(64));
    await userEvent.click(screen.getByRole('button', { name: 'Text settings' }));
    const width = await screen.findByRole('slider', { name: 'Column width' });
    expect([width.getAttribute('min'), width.getAttribute('max')]).toEqual(['0', '3']);
    expect(screen.getByText('Medium')).toBeTruthy();
    fireEvent.keyDown(width, { key: 'ArrowLeft' });
    expect(screen.getByText('Narrow')).toBeTruthy();
    expect(screen.getByTestId('column').textContent).toBe(readerColumn(48));
    expect(JSON.parse(window.localStorage.getItem(TEXT_PREFS_STORAGE_KEY)!)).toEqual({ font: 'Georgia', size: 18, spacing: 1.6, width: 48 });
    fireEvent.keyDown(width, { key: 'End' });
    expect(screen.getByText('Full')).toBeTruthy();
    expect(screen.getByTestId('column').textContent).toBe(readerColumn(100));
    expect(JSON.parse(window.localStorage.getItem(TEXT_PREFS_STORAGE_KEY)!).width).toBe(100);
  });

  it('opens on the width Settings › Reader text saved', () => {
    window.localStorage.setItem(TEXT_PREFS_STORAGE_KEY, JSON.stringify({ font: 'Georgia', size: 18, spacing: 1.6, width: 80 }));
    render(<WithChoices />);
    expect(screen.getByTestId('column').textContent).toBe(readerColumn(80));
  });

  it('is not drawn without the choices', () => {
    top();
    expect(screen.queryByRole('button', { name: 'Text settings' })).toBeNull();
  });
});

describe('the record bar is one split button, the timer, then the voice', () => {
  it('draws a Recording group that holds Record and Levels, then the timer, then the voice, in Tab order (#4379)', () => {
    footer(api(), { voice: <button>Voice: Queen</button>, coldRead: { on: false, mode: false, setMode: vi.fn() } });
    const voice = screen.getByRole('button', { name: 'Voice: Queen' });
    const group = screen.getByRole('group', { name: 'Recording' });
    const parts = within(group)
      .getAllByRole('button')
      .map((button) => button.textContent || button.getAttribute('aria-label'));
    expect(parts).toEqual(['Record', 'Record options']);
    const order = [group, document.getElementById('btimer')!, voice];
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('marks Levels when listening has a problem', () => {
    footer(api(), { listenWhy: 'No microphone found' });
    expect(screen.getByRole('button', { name: 'Record options' }).querySelector('span[aria-hidden]')).not.toBeNull();
  });

  it('says why the text cannot follow on the Record options button and to a screen reader, and draws no sentence in the footer', async () => {
    footer(api(), { listenWhy: 'Choose a microphone.' });
    const options = screen.getByRole('button', { name: 'Record options' });
    const note = document.getElementById('blisten-why')!;
    expect(note.classList.contains('sr-only')).toBe(true);
    expect(note.getAttribute('role')).toBe('status');
    act(() => options.focus());
    expect((await screen.findByRole('tooltip')).textContent).toBe('Record options. Choose a microphone.');
    // A standing condition is not news: no toast for it.
    expect(overlay.getSnapshot().toasts).toEqual([]);
  });

  it('says a listening failure as a toast as well, once, and takes it down when it clears', async () => {
    const a = api();
    const view = footer(a, { listenWhy: 'The text cannot follow your voice: unplugged.', listenFailed: true });
    await waitFor(() => expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual(['The text cannot follow your voice: unplugged.']));
    expect(document.getElementById('blisten-why')!.getAttribute('role')).toBeNull();
    view.unmount();
  });

  it('chooses what the main button does at the top of the Levels menu, and locks the choice while a cold read runs', async () => {
    const setMode = vi.fn();
    const { rerender } = footer(api(), { coldRead: { on: false, mode: false, setMode } });
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    expect(within(group).getByRole('radio', { name: 'Record' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(within(group).getByRole('radio', { name: 'Cold read' }));
    expect(setMode).toHaveBeenCalledWith(true);
    rerender(
      <ApiProvider api={api().value}>
        <BoothFooter
          record={<button>Record</button>}
          seconds={0}
          recording={false}
          mic={mic}
          roomTone="Room tone −58 dBFS"
          keymap={defaultKeymap()}
          coldRead={{ on: true, mode: true, setMode }}
        />
      </ApiProvider>,
    );
    expect(
      within(await screen.findByRole('radiogroup', { name: 'Main button' }))
        .getByRole('radio', { name: 'Record' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('opens the Levels popover from the caret on the side of Record', async () => {
    footer(api());
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    expect(await screen.findByRole('dialog', { name: 'Record options' })).toBeTruthy();
  });
});

describe('roll-again-hint', () => {
  it('lists the R hint only while a take runs', () => {
    const { container, rerender } = footer(api());
    expect(container.textContent).not.toContain('Roll again');
    rerender(
      <ApiProvider api={api().value}>
        <BoothFooter record={<button>Record</button>} seconds={0} recording mic={mic} roomTone="Room tone −58 dBFS" keymap={defaultKeymap()} />
      </ApiProvider>,
    );
    expect(container.textContent).toContain('Roll again');
  });
});

// #4099: the Booth says which book is open.
describe('the-top-bar-names-the-open-book', () => {
  it('draws the name with a spoken label, and nothing without one', () => {
    top({ project: 'Voltage and the Undercroft' });
    expect(screen.getByTitle('Voltage and the Undercroft').textContent).toBe('Project: Voltage and the Undercroft');
    cleanup();
    top({ project: '' });
    expect(screen.queryByText('Project:')).toBeNull();
  });
});
