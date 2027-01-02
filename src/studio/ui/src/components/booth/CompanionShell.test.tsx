// @vitest-environment jsdom
import { pickup } from '../pickups/list/pickupFixtures';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import type { NarrationApi } from '../../types';
import type { DawTransport } from '../../api/contracts/daw';
import { CommandScope } from '../../input/router';
import { LiveCommandRouter } from '../../input/LiveCommandRouter';
import { CompanionShell } from './CompanionShell';
import { initialSession } from './readerModel';
import type { FollowCursor } from './useFollowCursor';
import type { TeleprompterSession } from './useTeleprompterSession';
import { WIRE_PICKUPS_NEXT_SUCCESS } from '../../api/mockFixtures';

afterEach(cleanup);

function baseSession(overrides: Partial<TeleprompterSession> = {}): TeleprompterSession {
  return {
    host: { phase: 'idle', message: '', engine: null, chapter: null, script: null, position: null },
    paused: false,
    textError: undefined,
    retryText: vi.fn(),
    recordAsked: false,
    modelMissing: false,
    stopFailed: false,
    stopRetry: 'idle',
    retryStop: vi.fn(),
    appStopOut: () => null,
    stopForLeave: vi.fn(),
    leaving: { current: false },
    sessionJoined: vi.fn(),
    pause: vi.fn(),
    session: initialSession,
    coldRead: false,
    device: 'USB mic',
    chosenDevice: 'USB mic',
    inputSource: 'daw',
    listenOn: vi.fn(),
    chooseOverDaw: vi.fn(),
    followDaw: vi.fn(),
    settingsLoaded: true,
    devices: [],
    devicesError: null,
    devicesLoading: false,
    loadDevices: vi.fn(),
    model: 'tiny',
    changeModel: vi.fn(),
    engine: 'whisper',
    engines: [{ value: 'whisper', label: 'Whisper', title: 'OpenAI Whisper, run on this computer - the default' }],
    changeEngine: vi.fn(),
    paragraphs: undefined,
    rows: [],
    cursor: 0,
    active: false,
    status: '',
    error: '',
    prompt: undefined,
    modelInstall: {} as TeleprompterSession['modelInstall'],
    start: vi.fn(),
    stop: vi.fn(),
    stopAndWait: async () => {},
    whenUp: async () => ({ ok: true, reason: '' }),
    stopIfRunning: async () => {},
    phase: 'idle',
    seek: vi.fn(),
    changeDevice: vi.fn(),
    closeModelPrompt: vi.fn(),
    ensureModel: async () => true,
    setStartWord: vi.fn(),
    reset: vi.fn(),
    canStart: true,
    startReason: '',
    ...overrides,
  };
}

function followCursor(): FollowCursor {
  return { following: true, resume: vi.fn(), readerRef: { current: null } };
}

function renderCompanion(overrides: Partial<Parameters<typeof CompanionShell>[0]> = {}, api: Partial<NarrationApi> = {}) {
  let pushTransport: (state: DawTransport) => void = () => {};
  const mock = createMockApi({
    companionModeEnter: vi.fn(async () => {}),
    companionModeExit: vi.fn(async () => {}),
    subscribeDawTransport: (onUpdate) => {
      pushTransport = onUpdate;
      return () => {};
    },
    ...api,
  });
  const onFullApp = vi.fn();
  const view = render(
    <MemoryRouter>
      <ApiProvider api={mock}>
        <LiveCommandRouter>
          <CommandScope kind="booth">
            <CompanionShell
              session={baseSession()}
              follow={followCursor()}
              chapterTitle="Chapter 5 — Advice from a Caterpillar"
              onFullApp={onFullApp}
              {...overrides}
            />
          </CommandScope>
        </LiveCommandRouter>
      </ApiProvider>
    </MemoryRouter>,
  );
  return { ...view, api: mock, onFullApp, pushTransport: (state: DawTransport) => act(() => pushTransport(state)) };
}

describe('CompanionShell', () => {
  // The note section, not built yet, moved from second to last so the working sections come first (alignment audit XBO-32).
  it('lays out CompactShell: the Companion heading, Full app, and the script, pickups, hotkeys, this-chapter and note sections in order', () => {
    renderCompanion();
    expect(screen.getByRole('heading', { level: 1, name: 'Companion' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Full app' })).toBeTruthy();
    const main = screen.getByRole('main');
    const sections = within(main)
      .getAllByRole('region')
      .map((region) => document.getElementById(region.getAttribute('aria-labelledby') ?? '')?.textContent);
    expect(sections).toEqual(['Script', 'Pickups', 'Hotkeys (while this window has focus)', 'This chapter', 'Note at playhead']);
    expect(within(main).getByText('Chapter 5 — Advice from a Caterpillar')).toBeTruthy();
  });

  it("narrows and pins the one window on mount and puts it back on unmount (src/studio/desktop/bindings_companion.go's bindings)", async () => {
    const { api, unmount } = renderCompanion();
    await waitFor(() => expect(api.companionModeEnter).toHaveBeenCalledTimes(1));
    expect(api.companionModeExit).not.toHaveBeenCalled();
    unmount();
    expect(api.companionModeExit).toHaveBeenCalledTimes(1);
  });

  it('says in a toast, outside the scrolling script, that the microphone may still be open, and stops again by itself (#3409)', async () => {
    vi.useFakeTimers();
    try {
      const retryStop = vi.fn();
      renderCompanion({ session: baseSession({ stopFailed: true, retryStop }) });
      const toast = overlay.getSnapshot().toasts.find((item) => /Listening did not stop/.test(item.text));
      expect(toast?.text).toBe('Listening did not stop, so the microphone may still be open. The app keeps trying.');
      expect(toast?.tone).toBe('error');
      expect(toast?.action).toBeUndefined();
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(retryStop).toHaveBeenCalledTimes(1);
      // Nothing is drawn in the script's own pane (the voice moves the reader away from the top of it).
      expect(screen.queryByText(/could not be stopped/)).toBeNull();
      cleanup();
      expect(overlay.getSnapshot().toasts.some((item) => /Listening did not stop/.test(item.text))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so, and stays usable, when the window could not be narrowed and pinned', async () => {
    renderCompanion({}, { companionModeEnter: vi.fn(async () => Promise.reject(new Error('The app is still starting.'))) });
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('The window was not pinned beside your DAW: The app is still starting.'),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Full app' })).toBeTruthy();
  });

  it('a session that failed is a toast, and nothing is drawn above the script for it', async () => {
    renderCompanion({ session: baseSession({ error: 'The microphone was unplugged.' }) });
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('The text cannot follow your voice: The microphone was unplugged.'),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Play that cannot start is off with its reason, still reachable by the keyboard', () => {
    renderCompanion({ session: baseSession({ canStart: false, device: '', startReason: 'Choose a microphone first.' }) });
    const play = screen.getByRole('button', { name: /^Play/ });
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(play.hasAttribute('disabled')).toBe(false);
  });

  it('Full app hands back to the full app', async () => {
    const user = userEvent.setup();
    const { onFullApp } = renderCompanion();
    await user.click(screen.getByRole('button', { name: 'Full app' }));
    expect(onFullApp).toHaveBeenCalledTimes(1);
  });

  it('takes the key chosen for Exit the Booth, twice, and names it (#4995)', async () => {
    const user = userEvent.setup();
    const base = createMockApi();
    const { onFullApp } = renderCompanion(
      {},
      {
        settingsForScope: async (scope) => {
          const all = await base.settingsForScope(scope);
          const field = all.Keymap!.find((entry) => entry.key === 'overrides')!;
          const value = JSON.stringify({ version: 1, bindings: { 'booth.exit': ['KeyQ'] } });
          return { ...all, Keymap: [{ ...field, effectiveValue: value }] };
        },
      },
    );
    await waitFor(() => expect(screen.getByText('Full app', { selector: 'dd' }).previousElementSibling?.textContent).toBe('QQ'));
    await user.keyboard('q');
    expect(screen.getByRole('main').textContent).toContain('Press Q again to return to the full app.');
    await user.keyboard('q');
    expect(onFullApp).toHaveBeenCalledTimes(1);
  });

  it('Escape once asks, Escape again returns to the full app', async () => {
    const user = userEvent.setup();
    const { onFullApp } = renderCompanion();
    await user.keyboard('{Escape}');
    expect(onFullApp).not.toHaveBeenCalled();
    expect(screen.getByText('Press Esc again to return to the full app.').closest('[role="status"]')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(onFullApp).toHaveBeenCalledTimes(1);
  });

  it("reports REAPER's playhead from the live transport: stopped, playing with its time, and recording", () => {
    const { pushTransport } = renderCompanion();
    const header = screen.getByRole('banner');
    expect(within(header).getByText('Playhead stopped')).toBeTruthy();
    pushTransport({ playing: true, recording: false, position: 134.6 });
    expect(within(header).getByText('Playhead 2:14.6')).toBeTruthy();
    pushTransport({ playing: true, recording: true, position: 200.04 });
    expect(within(header).getByText('Recording · 3:20.0')).toBeTruthy();
    pushTransport({ playing: false, recording: false });
    expect(within(header).getByText('Playhead stopped')).toBeTruthy();
  });

  it('does not say the playhead is stopped while the app reads aloud: it says it is reading, or paused (#2649)', () => {
    const view = renderCompanion({ session: baseSession({ active: true }) });
    const header = screen.getByRole('banner');
    expect(within(header).queryByText('Playhead stopped')).toBeNull();
    expect(within(header).getByText('Reading')).toBeTruthy();
    view.unmount();
    renderCompanion({ session: baseSession({ active: true, paused: true }) });
    expect(within(screen.getByRole('banner')).queryByText('Playhead stopped')).toBeNull();
    expect(within(screen.getByRole('banner')).getByText('Paused')).toBeTruthy();
  });

  it("keeps REAPER's own state in the badge while reading: recording wins over reading (#2649)", () => {
    const { pushTransport } = renderCompanion({ session: baseSession({ active: true }) });
    pushTransport({ playing: true, recording: true, position: 5 });
    expect(within(screen.getByRole('banner')).getByText('Recording · 0:05.0')).toBeTruthy();
  });

  it('says Playhead moving, not Reading, when REAPER plays during a session, and Stopping while it ends (#2649)', () => {
    const { pushTransport } = renderCompanion({ session: baseSession({ active: true }) });
    pushTransport({ playing: true, recording: false });
    expect(within(screen.getByRole('banner')).getByText('Playhead moving')).toBeTruthy();
    expect(within(screen.getByRole('banner')).queryByText('Reading')).toBeNull();
    pushTransport({ playing: false, recording: false });
    expect(within(screen.getByRole('banner')).getByText('Reading')).toBeTruthy();
  });

  it('says Stopping while the session ends', () => {
    renderCompanion({ session: baseSession({ active: true, host: { ...baseSession().host, phase: 'stopping' } }) });
    expect(within(screen.getByRole('banner')).getByText('Stopping')).toBeTruthy();
  });

  it('Play, Pause and Stop reading name themselves in a tooltip, with the key where the action has one (#2649)', async () => {
    const user = userEvent.setup();
    const view = renderCompanion();
    const play = screen.getByRole('button', { name: 'Play' });
    expect(play.getAttribute('aria-keyshortcuts')).toBe('Space');
    await user.hover(play);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Play (Space)');
    view.unmount();
    renderCompanion({ session: baseSession({ active: true }) });
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause.getAttribute('aria-keyshortcuts')).toBe('Space');
    await user.hover(pause);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Pause (Space)');
    await user.unhover(pause);
    await user.hover(screen.getByRole('button', { name: 'Stop reading' }));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Stop reading');
  });

  it('draws the header (the resume prompt) above the script box, not inside its scroll box (#2649)', () => {
    renderCompanion({ header: <section aria-label="Where you stopped">Prompt</section> });
    const prompt = screen.getByRole('region', { name: 'Where you stopped' });
    const box = document.getElementById('companion-script')!;
    expect(box.contains(prompt)).toBe(false);
    expect(prompt.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws the scroll box focus ring on a wrapper without the fade mask, which would clip it (#2649)', () => {
    renderCompanion();
    const box = screen.getByRole('group', { name: 'Script text, scrollable' });
    expect(box.className).toContain('mask-image');
    expect(box.className).not.toContain('outline-2');
    const ring = screen.getByTestId('companion-script-focus');
    expect(ring.className).toContain('has-[:focus-visible]:outline-2');
    expect(ring.className).not.toContain('mask');
    expect(ring.contains(box)).toBe(true);
  });

  it('titles the page with the Heading primitive (#2649)', () => {
    renderCompanion();
    expect(screen.getByRole('heading', { level: 1, name: 'Companion' }).className).toContain('--font-size-page-title');
  });

  it('Play and Stop reading are icon buttons: an icon, no words, named for what they do (#2649)', () => {
    renderCompanion({ session: baseSession({ active: true }) });
    for (const name of ['Pause', 'Stop reading']) {
      const button = screen.getByRole('button', { name });
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
    }
  });

  it('Stop reading is dimmed and takes no press once the session has ended (#2649)', () => {
    renderCompanion({ session: baseSession({ active: false, host: { ...baseSession().host, phase: 'stopped' } }) });
    const stop = screen.getByRole('button', { name: 'Stop reading' });
    expect(stop.hasAttribute('disabled') || stop.getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('reserves the note-at-playhead section with an honest "Coming soon", not an empty gap or a made-up note', () => {
    renderCompanion();
    const section = screen.getByRole('region', { name: 'Note at playhead' });
    expect(within(section).getByText('Coming soon')).toBeTruthy();
    expect(within(section).queryByRole('button')).toBeNull();
  });

  // The section reads the Pickups page's list, read-only.
  it("reads the Pickups page's list: what is left and the pickup last jumped to, with no actions of its own", async () => {
    renderCompanion(
      {},
      {
        pickupsState: async () => WIRE_PICKUPS_NEXT_SUCCESS,
        pickupsCount: async () => ({ status: 'started' }),
        pickupsList: async () => ({ pickups: [pickup({ id: 'speech:a:1' }), pickup({ id: 'speech:a:2', done: false })], leftOut: [] }),
      },
    );
    const section = screen.getByRole('region', { name: 'Pickups' });
    expect(await within(section).findByText('2 pickups remaining of 2')).toBeTruthy();
    expect(within(section).getByText(/Mispronounced "labyrinthine"/)).toBeTruthy();
    expect(within(section).queryByText('Coming soon')).toBeNull();
    expect(within(section).queryByRole('button')).toBeNull();
  });

  it('fills the this-chapter section from the shared chapter list, with no made-up numbers and no buttons', async () => {
    renderCompanion({ chapterId: 'nope', thisChapter: null });
    const section = screen.getByRole('region', { name: 'This chapter' });
    expect(await within(section).findByText('Nothing measured for this chapter yet.')).toBeTruthy();
    expect(within(section).queryByRole('button')).toBeNull();
  });

  it('lists the gestures that work here, and says the ones from REAPER are not there yet', () => {
    renderCompanion();
    const hotkeys = screen.getByRole('region', { name: 'Hotkeys (while this window has focus)' });
    expect(within(hotkeys).getByText('Play or pause')).toBeTruthy();
    expect(within(hotkeys).getByText('Full app')).toBeTruthy();
    expect(within(hotkeys).getByText(/from REAPER are not available yet/i)).toBeTruthy();
  });

  it('Play starts the same session the dialog would (reading.toggle), and Space does too', async () => {
    const user = userEvent.setup();
    const start = vi.fn();
    renderCompanion({ session: baseSession({ start }) });
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await user.keyboard(' ');
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
  });

  it('pauses and stops a running session', async () => {
    const user = userEvent.setup();
    const pause = vi.fn();
    const stop = vi.fn();
    renderCompanion({ session: baseSession({ active: true, pause, stop }) });
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(pause).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'Stop reading' }));
    expect(stop).toHaveBeenCalled();
  });

  it('is the whole window: the page behind it is hidden and inert while it shows, and given back after', () => {
    const behind = document.createElement('div');
    behind.textContent = 'The full app';
    document.body.append(behind);
    const { unmount } = renderCompanion();
    expect(behind.getAttribute('aria-hidden')).toBe('true');
    expect(behind.hasAttribute('inert')).toBe(true);
    expect(screen.getByRole('main')).toBeTruthy();
    unmount();
    expect(behind.hasAttribute('aria-hidden')).toBe(false);
    expect(behind.hasAttribute('inert')).toBe(false);
    behind.remove();
  });
  // #4045: with no text to show the box says what failed and offers Retry; Play is off with that reason, and the listening is not blamed.
  it('a chapter text that was not read says so in the script box, with Retry, and keeps Play off', async () => {
    const retryText = vi.fn(async () => {});
    renderCompanion({ session: baseSession({ textError: 'the database is locked', error: 'the database is locked', retryText }), chapterId: 'c1' });
    expect(screen.getByText('The text was not read.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-description')).toBe('The chapter’s text was not read.');
    expect(overlay.getSnapshot().toasts).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryText).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual([
        'The chapter’s text could not be read. The app keeps trying. Reason: the database is locked',
      ]),
    );
    expect(overlay.getSnapshot().toasts[0]!.action).toBeUndefined();
  });
});
