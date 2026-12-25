// @vitest-environment jsdom
// #4533, #3409: what still runs that no page owns shows as one header mark, and follows the real recording and listening state.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../booth/takeTone', async (original) => ({ ...(await original<typeof import('../booth/takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import { createOverlayService } from '../../overlay/overlayService';
import type { DawTransport } from '../../api/contracts/daw';
import type { NarrationApi, TeleprompterState } from '../../types';
import { forgetListeningClaims } from '../booth/listening/listeningClaims';
import { BoothNextPage } from '../booth/page/BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from '../booth/page/testPage';
import { forgetAppTake } from '../booth/record/useRecordControl';
import { LISTENING_STILL_OPEN } from '../booth/toastSentences';
import { forgetListeningStops } from '../booth/useTeleprompterSession';
import { RunningMark } from './RunningMark';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  forgetAppTake();
  forgetListeningClaims();
  forgetListeningStops();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const IDLE: TeleprompterState = { phase: 'idle', message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null };

function mount() {
  let state: TeleprompterState = IDLE;
  const states = new Set<(next: TeleprompterState) => void>();
  const publish = (phase: TeleprompterState['phase']) => {
    state = { ...state, phase };
    states.forEach((listener) => listener(state));
  };
  const daw = dawFor('reaper');
  const transports = new Set<(next: DawTransport) => void>();
  const listen = (listener: (next: DawTransport) => void) => {
    transports.add(listener);
    return () => void transports.delete(listener);
  };
  let held = false;
  const reaper = (recording: boolean) =>
    act(async () => {
      held = recording;
      transports.forEach((listener) => listener({ playing: recording, recording }));
    });
  const projectState = daw.projectState.bind(daw);
  daw.projectState = async () => ({ ...(await projectState()), ...(held ? { playState: 'recording' as const } : {}) });
  daw.subscribeTransport = listen;
  const answers = { stop: false };
  daw.recordStop = vi.fn(async () =>
    answers.stop
      ? { ok: true, changed: true, message: '', undoSteps: 1 }
      : { ok: false, changed: false, message: 'REAPER is busy', refused: 'REAPER is busy', undoSteps: 0 },
  );
  const slow = { ms: 0 };
  const teleprompterStop = vi.fn(async () => {
    if (slow.ms) await new Promise((resolve) => setTimeout(resolve, slow.ms));
    if (!answers.stop) throw new Error('the host is busy');
    publish('stopped');
  });
  const api = pageApi({
    teleprompterStop,
    teleprompterState: async () => state,
    subscribeTeleprompterState: (listener: (next: TeleprompterState) => void) => {
      states.add(listener);
      return () => void states.delete(listener);
    },
    subscribeDawTransport: listen,
    teleprompterSaveFlags: async () => [],
    passageMapRecordRun: async () => [],
    bootstrap: async () => ({ ...(await pageApi().bootstrap()), dawFileLinked: true, dawReachable: true, dawProjectMatches: true }),
    readAloudReaperState: async () => ({
      status: held ? ('recording_here' as const) : ('ready' as const),
      message: '',
      playing: held,
      recording: held,
    }),
  } as Partial<NarrationApi>);
  const overlay = createOverlayService();
  const journal = newJournal();
  const openBooth = vi.fn();
  const page = (where: string) => (
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay}>
      {where === '/booth' && <BoothNextPage hasManuscript navigate={vi.fn()} />}
      <RunningMark pathname={where} daw="REAPER" chapterTitle={() => 'Chapter One'} onOpenBooth={openBooth} />
    </BoothHost>
  );
  const view = render(page('/booth'));
  const goTo = (where: string) => act(async () => view.rerender(page(where)));
  const record = async () => {
    await screen.findByText('Nobody', { exact: false });
    const main = () => document.getElementById('brec') as HTMLButtonElement;
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(main().textContent).toBe('Stop'));
    await reaper(true);
  };
  return { goTo, record, reaper, publish, answers, slow, states, openBooth, overlay, daw, teleprompterStop };
}

const mark = () => document.querySelector('[data-running-mark]');
const toasts = (page: ReturnType<typeof mount>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);

describe('the header mark for what still runs', () => {
  it('shows a take left recording on another page, opens the Booth, and goes when REAPER stops', async () => {
    const page = mount();
    await page.record();
    expect(mark()).toBeNull();
    await page.goTo('/script');
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
    await waitFor(() => expect(screen.getByRole('status', { name: 'Still running' }).textContent).toBe('REAPER is still recording'));
    fireEvent.click(screen.getByRole('button', { name: 'REAPER is recording' }));
    expect(page.openBooth).toHaveBeenCalled();
    await page.goTo('/companion');
    expect(mark()).toBeNull();
    await page.goTo('/script');
    await page.reaper(false);
    await waitFor(() => expect(mark()).toBeNull());
  });

  it('keeps the mark and says to stop in REAPER when its Stop is refused, and keeps the take when it is taken', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await waitFor(() => expect(toasts(page)).toContain('REAPER did not stop. Stop it in REAPER.'));
    expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy();
    page.answers.stop = true;
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await waitFor(() => expect(mark()).toBeNull());
    expect(toasts(page)).not.toContain('REAPER did not stop. Stop it in REAPER.');
    const saved = page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Take saved');
    expect(saved?.action?.label).toBe('Undo');
  });

  it('claims a take that started after the Booth was left and could not be stopped', async () => {
    const page = mount();
    const start = page.daw.recordStart.bind(page.daw);
    let answer = () => {};
    page.daw.recordStart = vi.fn(async (...args: Parameters<typeof start>) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return start(...args);
    });
    await screen.findByText('Nobody', { exact: false });
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => void fireEvent.click(document.getElementById('brec')!));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalled());
    await page.goTo('/script');
    await act(async () => answer());
    await page.reaper(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
  });

  it('takes its error down when what it could not stop ends by itself', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(toasts(page)).toContain(LISTENING_STILL_OPEN));
    await act(async () => page.publish('stopped'));
    await waitFor(() => expect(toasts(page)).not.toContain(LISTENING_STILL_OPEN));
  });

  it.each([
    ['taken', true],
    ['refused twice', false],
  ])("leaves out a session the Booth's own slow stop is still out for, %s", async (_name, taken) => {
    const page = mount();
    await page.record();
    page.answers.stop = true;
    page.slow.ms = 2000;
    await act(async () => page.publish('running'));
    const said: string[] = [];
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await waitFor(() => expect(page.overlay.getSnapshot().dialogs.length).toBeGreaterThan(0));
    if (!taken) {
      // The take's stop is accepted; every listening stop after it is refused.
      const stopTake = page.daw.recordStop;
      page.daw.recordStop = vi.fn(async () => {
        const answer = await stopTake();
        page.answers.stop = false;
        return answer;
      });
    }
    await act(async () => {
      const [dialog] = page.overlay.getSnapshot().dialogs;
      if (dialog.kind === 'confirm') dialog.answer(true);
    });
    await page.reaper(false);
    await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalled());
    await page.goTo('/script');
    for (let passed = 0; passed < 8000; passed += 250) {
      await act(() => vi.advanceTimersByTimeAsync(250));
      if (mark()) said.push(mark()!.textContent ?? '');
    }
    if (taken) expect(said).toEqual([]);
    else expect(screen.getByRole('button', { name: 'Microphone on' })).toBeTruthy();
  });

  it('says one thing about a take stopped from the mark while the Booth is opened', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    let answer = () => {};
    page.daw.recordStop = vi.fn(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return { ok: true, changed: true, message: '', undoSteps: 1 };
    });
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop the recording' })));
    await page.goTo('/booth');
    await waitFor(() => expect(document.getElementById('brec')!.textContent).toBe('Stop'));
    await act(async () => answer());
    await page.reaper(false);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(toasts(page).filter((text) => /Take saved|stopped recording/.test(text))).toEqual(['Take saved']);
  });

  it('drops the recording error and keeps a focused keyboard on the DAW chip when REAPER stops by itself', async () => {
    const page = mount();
    await page.record();
    await page.goTo('/script');
    const chip = document.body.appendChild(document.createElement('span'));
    chip.setAttribute('data-engine-chip', '');
    const button = chip.appendChild(document.createElement('button'));
    const stop = () => screen.getByRole('button', { name: 'Stop the recording' });
    await act(async () => void fireEvent.click(stop()));
    await waitFor(() => expect(toasts(page)).toContain('REAPER did not stop. Stop it in REAPER.'));
    stop().focus();
    await page.reaper(false);
    await waitFor(() => expect(mark()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(toasts(page)).not.toContain('REAPER did not stop. Stop it in REAPER.');
    chip.remove();
  });

  it('does not claim a take started by hand in REAPER', async () => {
    const page = mount();
    await page.goTo('/script');
    await page.reaper(true);
    expect(mark()).toBeNull();
  });

  it('shows a listening session no page owns, and turns the microphone off', async () => {
    const page = mount();
    await page.goTo('/script');
    await act(async () => page.publish('running'));
    expect(screen.getByRole('button', { name: 'Microphone on' })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(toasts(page)).toContain(LISTENING_STILL_OPEN));
    expect(mark()).toBeTruthy();
    page.answers.stop = true;
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Turn the microphone off' })));
    await waitFor(() => expect(mark()).toBeNull());
    expect(page.teleprompterStop).toHaveBeenCalledTimes(2);
    expect(toasts(page)).not.toContain(LISTENING_STILL_OPEN);
  });

  it('names the recording first when the take left behind also listens', async () => {
    const page = mount();
    await page.record();
    await act(async () => page.publish('running'));
    await page.goTo('/script');
    await waitFor(() => expect(screen.getByRole('button', { name: 'REAPER is recording' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Microphone on' })).toBeNull();
  });
});
