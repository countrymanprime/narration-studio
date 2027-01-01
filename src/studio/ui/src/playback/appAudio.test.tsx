// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import { createMockApi } from '../api/mockApi';
import type { DawMockControl } from '../api/dawMock';
import { overlay } from '../overlay/overlayService';
import { useRangePlayer } from '../components/engine/useRangePlayer';
import { useTrackPlayback } from '../components/engine/useTrackPlayback';
import { usePreviewAudio } from '../components/storybible/usePreviewAudio';
import { WIRE_TRACKS_PROJECT } from '../api/mockFixtures';
import { useSamplePlayer } from '../components/voicesamples/useSamplePlayer';
import { playTestSound } from '../components/voicesamples/testSound';
import { playSample, samplePlayerState, stopSample } from '../components/voicesamples/samplePlayerStore';
import { APP, playThrough } from './providers';
import * as unsavedDrafts from '../studio/drafts/unsavedDrafts';
import {
  askToPlayAgain,
  withdrawPlayNotice,
  recordingSentence,
  refusedForRecording,
  registerAppAudio,
  registerPlayNotice,
  sayNothingPlays,
  setDawRecording,
  stoppedForRecordingSentence,
} from './appAudio';
import { useStopAppAudioOnRecording } from './useStopAppAudioOnRecording';

// #4477: nothing the app plays may end up in a take.
class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = 10;
  paused = true;
  play = vi.fn(() => ((this.paused = false), Promise.resolve()));
  pause = vi.fn(() => void (this.paused = true));
}
let made: FakeAudio[] = [];
let toast: ReturnType<typeof vi.fn>;
const undo: Array<() => void> = [];
const STOPPED = [stoppedForRecordingSentence('REAPER'), { tone: 'error', topic: 'recording-stopped-audio' }];
const REFUSED = recordingSentence('REAPER');

beforeEach(() => {
  made = [];
  vi.stubGlobal('Audio', function () {
    const audio = new FakeAudio();
    made.push(audio);
    return audio;
  });
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined) as unknown as ReturnType<typeof vi.fn>;
});
afterEach(() => {
  cleanup();
  act(() => setDawRecording(null));
  stopSample();
  for (const off of undo.splice(0)) off();
  toast.mockRestore();
  vi.unstubAllGlobals();
});

describe('a-play-that-did-nothing-is-asked-about', () => {
  const asked = () => overlay.getSnapshot().dialogs.flatMap((entry) => (entry.kind === 'confirm' ? [entry] : []));
  const ask = (retry = vi.fn()) => (askToPlayAgain('a-play', 'No sound.', retry), retry);
  afterEach(() => withdrawPlayNotice('a-play'));

  it('asks with Retry, which a press or a held key aimed elsewhere cannot answer', async () => {
    const retry = ask();
    const [question] = asked();
    expect(question!.spec).toMatchObject({ title: 'It did not play', body: 'No sound.', confirmLabel: 'Retry', armAfterMs: 500, ignoreEnterAfterMs: 500 });
    await act(async () => question!.answer(true));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('is closed unanswered by a newer play, and by a recording with nothing sounding', async () => {
    const retry = ask();
    await act(async () => withdrawPlayNotice('a-play'));
    expect(asked()).toEqual([]);
    ask(retry);
    await act(async () => setDawRecording('REAPER'));
    expect(asked()).toEqual([]);
    expect(retry).not.toHaveBeenCalled();
  });

  it('waits while a text box has the keyboard, and a newer play calls off a question still waiting', async () => {
    vi.useFakeTimers();
    const box = document.body.appendChild(document.createElement('textarea'));
    box.focus();
    ask();
    expect(asked()).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1600)));
    expect(asked()).toHaveLength(1);
    await act(async () => withdrawPlayNotice('a-play'));
    ask();
    await act(async () => withdrawPlayNotice('a-play'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(asked()).toEqual([]);
    box.remove();
    vi.useRealTimers();
  });

  it('is only said while the leave question is open', () => {
    const open = vi.spyOn(unsavedDrafts, 'leaveQuestionOpen').mockReturnValue(true);
    ask();
    expect(asked()).toEqual([]);
    expect(toast).toHaveBeenCalledWith('No sound.', { tone: 'error', topic: 'a-play' });
    open.mockRestore();
  });
});

describe('a-recording-stops-what-the-app-plays', () => {
  it('asks every player, takes the plays notices away and says why once', () => {
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    const stops = [vi.fn(() => true), vi.fn(() => false), vi.fn(() => true)];
    undo.push(...stops.map((stop) => registerAppAudio(stop, () => true)), registerPlayNotice('a-play'));
    setDawRecording('REAPER');
    // A renamed or repeated report of the same recording stops nothing again.
    setDawRecording('REAPER');
    for (const stop of stops) expect(stop).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledWith('a-play');
    expect(toast.mock.calls).toEqual([STOPPED]);
    dismiss.mockRestore();
  });

  it('says nothing when nothing was sounding', () => {
    undo.push(
      registerAppAudio(
        () => false,
        () => false,
      ),
    );
    setDawRecording('REAPER');
    expect(toast).not.toHaveBeenCalled();
  });

  it('stops a range player that plays, and starts none while the recording lasts', () => {
    const { result } = renderHook(() => useRangePlayer((file) => file));
    const range = { sourceFile: 'a.wav', rangeStart: 1, rangeEnd: 2 };
    act(() => result.current.play(range));
    act(() => setDawRecording('REAPER'));
    expect(result.current.isPlaying).toBe(false);
    expect(made[0]!.paused).toBe(true);
    expect(toast.mock.calls).toEqual([STOPPED]);
    act(() => result.current.play(range));
    expect(made[0]!.play).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenLastCalledWith(REFUSED, expect.anything());
  });

  it('stops a voice sample, and refuses the next one', () => {
    const report = vi.fn();
    playSample('one', { by: Symbol('page'), url: 'one.wav', report });
    setDawRecording('REAPER');
    expect(samplePlayerState().status).toBe('idle');
    expect(toast.mock.calls).toEqual([STOPPED]);
    playSample('one', { by: Symbol('page'), url: 'one.wav', report });
    expect(samplePlayerState().status).toBe('idle');
    expect(toast).toHaveBeenLastCalledWith(REFUSED, { tone: 'error', topic: 'recording-stopped-audio' });
  });

  it('never starts the app as a provider, even when the DAW never answered (the press came first)', async () => {
    const hung = { name: 'REAPER', readiness: () => ({ ready: true as const }), play: () => new Promise<never>(() => {}) };
    const app = { name: APP, readiness: () => ({ ready: true as const }), play: vi.fn(() => ({ played: true as const })) };
    const asked = playThrough([hung, app], 0, { deadlineMs: 1 });
    setDawRecording('REAPER');
    await expect(asked).resolves.toMatchObject({ by: null, notice: REFUSED });
    expect(app.play).not.toHaveBeenCalled();
  });

  it('takes every message saying the DAW records away when the recording ends, on any topic, and no other', () => {
    toast.mockRestore();
    setDawRecording('REAPER');
    overlay.toast(REFUSED, { tone: 'error', topic: 'a-play' });
    overlay.toast(stoppedForRecordingSentence('REAPER'), { tone: 'error', topic: 'another-play' });
    sayNothingPlays();
    overlay.toast('The note was not saved.', { tone: 'error', topic: 'a-note' });
    setDawRecording(null);
    expect(overlay.getSnapshot().toasts.map((message) => message.text)).toEqual(['The note was not saved.']);
    overlay.dismissTopic('a-note');
  });

  it('answers at once while a recording is known of: no DAW is asked, however slow', async () => {
    const play = vi.fn(() => new Promise<never>(() => {}));
    const keepQuiet = vi.fn(() => new Promise<string | null>(() => {}));
    setDawRecording('REAPER');
    const hung = { name: 'REAPER', readiness: () => ({ ready: true as const }), play };
    // No deadline: waiting on either call would never end.
    await expect(playThrough([hung], 0, { keepQuiet })).resolves.toEqual({ by: null, notice: REFUSED, passed: [] });
    expect(play).not.toHaveBeenCalled();
    expect(keepQuiet).not.toHaveBeenCalled();
  });

  it('a refused press says it once: a page notice of the same recording is taken away', () => {
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    undo.push(registerPlayNotice('a-play'));
    sayNothingPlays();
    expect(dismiss).toHaveBeenCalledWith('a-play');
    dismiss.mockRestore();
  });

  it('lets a player start once the recording has ended', () => {
    setDawRecording('REAPER');
    expect(refusedForRecording()).toBe(true);
    setDawRecording(null);
    expect(refusedForRecording()).toBe(false);
  });

  it('stops the track player, and it stays stopped', async () => {
    const tracks = WIRE_TRACKS_PROJECT.tracks;
    const { result } = renderHook(() =>
      useTrackPlayback(
        tracks,
        0,
        () => {},
        (file) => file,
      ),
    );
    act(() => result.current.togglePlay());
    expect(result.current.isPlaying).toBe(true);
    act(() => setDawRecording('REAPER'));
    expect(result.current.isPlaying).toBe(false);
    act(() => result.current.togglePlay());
    expect(result.current.isPlaying).toBe(false);
  });

  it('drops a pronunciation preview still being asked for, and asks for none during the take', async () => {
    let ready: (preview: never) => void = () => {};
    const requestPreview = vi.fn(() => new Promise<never>((resolve) => (ready = resolve)));
    const { result } = renderHook(() => usePreviewAudio({ resetKey: 'e', requestPreview, onAssetRequired: vi.fn(), notify: vi.fn() }));
    act(() => void result.current.playPreview());
    act(() => setDawRecording('REAPER'));
    expect(toast.mock.calls).toEqual([STOPPED]);
    await act(async () => ready({ status: 'ready', audioBase64: 'AAAA', mimeType: 'audio/wav' } as never));
    expect(made).toHaveLength(0);
    act(() => void result.current.playPreview());
    expect(requestPreview).toHaveBeenCalledTimes(1);
  });

  // The page's own effect also stops a sample on a recording: the watcher asks first, so the stop is still said.
  it('says why when a page that stops its own sample is mounted beside the watcher', async () => {
    const api = createMockApi({}, { daw: {} });
    const control = window.__NARRATION_MOCK_DAW__ as DawMockControl;
    let play: (id: string) => void = () => {};
    function Page() {
      const player = useSamplePlayer();
      play = (id) => player.play(id);
      return null;
    }
    function App() {
      useStopAppAudioOnRecording();
      return <Page />;
    }
    render(
      <ApiProvider api={api}>
        <App />
      </ApiProvider>,
    );
    await act(async () => play('one'));
    expect(samplePlayerState().status).not.toBe('idle');
    await act(async () => control.startInDaw());
    expect(samplePlayerState().status).toBe('idle');
    expect(toast.mock.calls).toContainEqual(STOPPED);
  });

  it('stops the test sound, and plays none during a recording', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:tone'), revokeObjectURL: vi.fn() }));
    const ended = vi.fn();
    await playTestSound('', ended);
    setDawRecording('REAPER');
    expect(made[0]!.paused).toBe(true);
    expect(ended).toHaveBeenCalledTimes(1);
    await playTestSound('', ended);
    expect(made).toHaveLength(1);
    expect(toast).toHaveBeenLastCalledWith(REFUSED, expect.anything());
  });

  it('reports no failure for a test sound a recording stopped while it was starting', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:tone'), revokeObjectURL: vi.fn() }));
    let fail: (reason: unknown) => void = () => {};
    vi.stubGlobal('Audio', function () {
      const audio = new FakeAudio();
      audio.play = vi.fn(() => new Promise<void>((_, reject) => (fail = reject)));
      return audio;
    });
    const result = playTestSound('');
    await act(async () => {});
    setDawRecording('REAPER');
    fail(new DOMException('stopped', 'AbortError'));
    await expect(result).resolves.toBeUndefined();
  });

  it('hears the DAW through the app watcher', async () => {
    const stop = vi.fn(() => true);
    undo.push(registerAppAudio(stop, () => true));
    const api = createMockApi({}, { daw: {} });
    const control = window.__NARRATION_MOCK_DAW__ as DawMockControl;
    function Watcher() {
      useStopAppAudioOnRecording();
      return null;
    }
    render(
      <ApiProvider api={api}>
        <Watcher />
      </ApiProvider>,
    );
    await act(async () => {});
    await act(async () => control.startInDaw());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls).toContainEqual(STOPPED);
  });
});
