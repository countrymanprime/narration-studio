// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DawCapabilities, DawResult } from '../../../api/contracts/daw';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import type { DawClient } from '../../../ports/index';
import { PortOverrides } from '../../../ports/usePort';
import { overlay } from '../../../overlay/overlayService';
import { setDawRecording } from '../../../playback/appAudio';
import { previewPlayOwner } from '../../../playback/dawPlayOwner';
import { READ_FAILED, type DawRead } from '../../../playback/providers';
import { PLAY_DEADLINE_MS } from '../../engine/ShowInDaw';
import type { LinePassage, LineTake } from './types';
import { appAudioPlaying } from '../../../playback/appAudio';
import { playSample, samplePlayerState, stopSample } from '../../voicesamples/samplePlayerStore';
import { useTakeCompare } from './useTakeCompare';
import { onPlayStart, startingPlay } from '../../../playback/onePlay';
import type { DawPreviewPosition } from '../../../api/contracts/daw';
import { takeUnplayable, useTakeAudition } from './useTakeAudition';

const FELL_BACK = 'Played in the app instead.';

// #2251 item 32, as the owner revised it: a take plays through the DAW's preview when it is ready, and through the app's player with a notice
// when it is not or refuses; a DAW that is recording keeps the room quiet.

const take = (id: string, sourceLength = 4): LineTake => ({
  id,
  label: id,
  active: false,
  usable: true,
  sourceFile: `/book/${id}.wav`,
  sourceStart: 2,
  sourceLength,
});
const LINE: LinePassage = { id: 'p1', chapterId: 'chapter-1', firstToken: 0, lastToken: 4, script: 'Garden', takes: [take('take-1'), take('take-2', 90)] };

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
}
let audio: FakeAudio;
const notices: string[] = [];
const retries: ((() => void) | undefined)[] = [];
const stopChapter = vi.fn();
/** The id of a take the passage no longer offers. */
let hidden: string | null = null;

function mount(caps: DawCapabilities | null, client: Partial<DawClient> = {}, read?: DawRead, toasts = false) {
  const daw: DawClient = { ...createMockDawClient(DAW_SETUPS.reaper), ...client };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={createMockApi()}>
      <PortOverrides clients={{ daw }}>{children}</PortOverrides>
    </ApiProvider>
  );
  return renderHook(
    () =>
      useTakeAudition({
        caps,
        ...(read ? { read } : {}),
        mediaUrl: (f) => f,
        passageOf: (t) => (LINE.takes.some((x) => x.id === t.id && x.id !== hidden) ? { ...LINE, takes: LINE.takes.filter((x) => x.id !== hidden) } : null),
        stopChapter,
        // `toasts`: the hook's own notices, as the page has them.
        ...(toasts
          ? {}
          : {
              notify: (text: string, retry?: () => void) => {
                notices.push(text);
                retries.push(retry);
              },
            }),
      }),
    { wrapper },
  );
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

let toast: ReturnType<typeof vi.fn>;
beforeEach(() => {
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined) as unknown as ReturnType<typeof vi.fn>;
  previewPlayOwner.forget();
  hidden = null;
  vi.useFakeTimers();
  audio = new FakeAudio();
  vi.stubGlobal('Audio', function () {
    return audio;
  });
  notices.length = 0;
  retries.length = 0;
  stopChapter.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a-linked-daw-plays-the-take', () => {
  it("asks the DAW to preview the take by its line's tokens, keeps the app silent, and shows it playing for its length", async () => {
    const previewTake = vi.fn(async (): Promise<DawResult> => ({ ok: true, changed: false, message: 'Playing.', undoSteps: 0 }));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(previewTake).toHaveBeenCalledWith('chapter-1', 0, 4, 'take-1');
    expect(audio.play).not.toHaveBeenCalled();
    expect(stopChapter).toHaveBeenCalled();
    expect(result.current.playingId).toBe('take-1');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(result.current.playingId).toBeNull();
  });
  it('shows a long take playing for the minute the preview plays', async () => {
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }) });
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(result.current.playingId).toBe('take-2');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(result.current.playingId).toBeNull();
  });
  it('a second press stops the preview in the DAW', async () => {
    const stopPreview = vi.fn(async (): Promise<DawResult> => ({ ok: true, changed: false, message: '', undoSteps: 0 }));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(stopPreview).toHaveBeenCalledTimes(1);
    expect(result.current.playingId).toBeNull();
  });
  it.each([
    [
      'refuses',
      async (): Promise<DawResult> => ({ ok: false, changed: false, message: 'REAPER is recording.', undoSteps: 0, refused: 'REAPER is recording.' }),
      /REAPER is recording\./,
    ],
    ['throws', () => Promise.reject(new Error('timed out')), /REAPER was not asked: timed out/],
  ])('plays the take in the app and says why when the DAW %s', async (_, previewTake, why) => {
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).toHaveBeenCalled();
    expect(result.current.playingId).toBe('take-1');
    expect(notices.join(' ')).toMatch(why);
    expect(notices.join(' ')).toContain(FELL_BACK);
  });
  it('plays the take in the app while the DAW is not running, with its sentence', async () => {
    const previewTake = vi.fn();
    const { result } = mount(DAW_SETUPS['reaper-off'], { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(previewTake).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalled();
    expect(notices.join(' ')).toContain(DAW_SETUPS['reaper-off'].capabilities.file_preview.message!);
    expect(notices.join(' ')).toContain(FELL_BACK);
  });
  it('is not sounding once a take played in the app has ended, so no dialog is kept shut after it (#4056)', async () => {
    const { result } = mount(DAW_SETUPS['reaper-off'], { previewTake: vi.fn() });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(appAudioPlaying()).toBe(true);
    act(() => void audio.dispatchEvent(new Event('ended')));
    await flush();
    expect(appAudioPlaying()).toBe(false);
  });

  it('a take whose line is gone asks the DAW nothing and plays in the app', async () => {
    const previewTake = vi.fn();
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    act(() => result.current.play(take('take-9')));
    await flush();
    expect(previewTake).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalled();
    expect(notices.join(' ')).toMatch(/line is not on the page any more\. Played in the app instead\./);
  });
  // #4117: the refusal carries its code, so the app stays quiet whatever the project-state read answers.
  it.each([
    ['idle', async () => ({ savedAt: null, unsavedChanges: false, playState: 'stopped' as const, playPosition: 0 })],
    ['failing', () => Promise.reject(new Error('read failed'))],
  ])('a preview refused with the recording code plays nothing in the app when the project-state read is %s', async (_name, projectState) => {
    const { result } = mount(DAW_SETUPS.reaper, {
      previewTake: async () => ({
        ok: false,
        changed: false,
        message: 'REAPER is recording.',
        undoSteps: 0,
        refused: 'REAPER is recording.',
        code: 'recording',
      }),
      projectState,
    });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).not.toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
    expect(notices.join(' ')).toMatch(/REAPER is recording/);
  });
  it('plays nothing while the DAW records, in the DAW or the app', async () => {
    const { result } = mount(DAW_SETUPS.reaper, {
      previewTake: async () => ({ ok: false, changed: false, message: 'REAPER is recording.', undoSteps: 0, refused: 'REAPER is recording.' }),
      projectState: async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 3 }),
    });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).not.toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
    expect(notices.join(' ')).toMatch(/REAPER is recording, so nothing plays/);
  });
  it('an answer that comes after the narrator stopped is ignored', async () => {
    let answer: (r: DawResult) => void = () => {};
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)) });
    act(() => result.current.play(LINE.takes[0]));
    act(() => result.current.stop());
    answer({ ok: false, changed: false, message: 'Late.', undoSteps: 0, refused: 'Late.' });
    await flush();
    expect(notices).toEqual([]);
    expect(result.current.playingId).toBeNull();
  });
});

describe('before-the-daw-answers', () => {
  it("a take plays before the DAW's capabilities answer: the DAW is asked at once and no notice says it is checking", async () => {
    const previewTake = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result } = mount(null, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(previewTake).toHaveBeenCalledTimes(1);
    expect(audio.play).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
    expect(result.current.playingId).toBe('take-1');
  });
  it('plays the take in the app when the DAW, not yet heard, refuses, and says why without a Retry, which would stop the take that plays', async () => {
    const previewTake = vi.fn().mockResolvedValue({ ok: false, changed: false, message: 'Not linked.', undoSteps: 0, refused: 'Not linked.' });
    const { result } = mount(null, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).toHaveBeenCalled();
    expect(notices).toEqual([`Not linked. ${FELL_BACK}`]);
    expect(result.current.waitingId).toBeNull();
    expect(retries[0]).toBeUndefined();
    expect(result.current.playingId).toBe('take-1');
  });
  it('asks in a dialog, with the hook’s own notices, when nothing played at all (#5046)', async () => {
    const previewTake = vi.fn().mockResolvedValue({ ok: false, changed: false, message: 'Recording.', undoSteps: 0, refused: 'Recording.' });
    const { result, unmount } = mount(null, { previewTake, projectState: vi.fn().mockResolvedValue({ playState: 'recording' }) }, undefined, true);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    const question = overlay.getSnapshot().dialogs.find((entry) => entry.kind === 'confirm');
    expect(question?.kind === 'confirm' && question.spec.title).toBe('It did not play');
    // Leaving the page closes it.
    await act(async () => unmount());
    expect(overlay.getSnapshot().dialogs).toEqual([]);
  });

  it('says why and offers Retry when nothing played at all, and Retry asks the DAW again', async () => {
    const previewTake = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, changed: false, message: 'Recording.', undoSteps: 0, refused: 'Recording.' })
      .mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const projectState = vi.fn().mockResolvedValue({ playState: 'recording' });
    const { result } = mount(null, { previewTake, projectState });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).not.toHaveBeenCalled();
    expect(previewTake).toHaveBeenCalledTimes(1);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/recording/i);
    expect(retries[0]).toBeTypeOf('function');
    // A comparison holds on the take that played nothing until Retry or another play.
    expect(result.current.waitingId).toBe(LINE.takes[0].id);
    projectState.mockResolvedValue({ playState: 'stopped' });
    act(() => retries[0]!());
    await flush();
    expect(previewTake).toHaveBeenCalledTimes(2);
  });
  it('a Retry offered for an older take plays nothing once a newer one was asked, and none plays after the page was left', async () => {
    const previewTake = vi.fn().mockResolvedValue({ ok: false, changed: false, message: 'Recording.', undoSteps: 0, refused: 'Recording.' });
    const projectState = vi.fn().mockResolvedValue({ playState: 'recording' });
    const { result, unmount } = mount(null, { previewTake, projectState });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.stop());
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    projectState.mockResolvedValue({ playState: 'stopped' });
    const calls = previewTake.mock.calls.length;
    act(() => retries[0]!());
    await flush();
    expect(previewTake).toHaveBeenCalledTimes(calls);
    unmount();
    act(() => retries[1]!());
    await flush();
    expect(previewTake).toHaveBeenCalledTimes(calls);
  });
  it('a Retry for a take no longer under its line plays nothing and says so', async () => {
    const previewTake = vi.fn().mockResolvedValue({ ok: false, changed: false, message: 'Recording.', undoSteps: 0, refused: 'Recording.' });
    const projectState = vi.fn().mockResolvedValue({ playState: 'recording' });
    const { result } = mount(null, { previewTake, projectState });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    hidden = LINE.takes[0].id;
    const calls = previewTake.mock.calls.length;
    act(() => retries[0]!());
    await flush();
    expect(previewTake).toHaveBeenCalledTimes(calls);
    expect(notices.at(-1)).toMatch(/line is not on the page any more/);
  });
  it('says a failed read, asks again, and plays the take in the app', async () => {
    const retry = vi.fn().mockResolvedValue(undefined);
    const { result } = mount(null, {}, { failed: true, retry });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).toHaveBeenCalled();
    expect(notices).toEqual([`${READ_FAILED} ${FELL_BACK}`]);
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

// #4124: the script's Play calls `stop`: a take that plays in the DAW, is being asked, or plays in the app is silenced.
describe('stop silences a take wherever it plays', () => {
  const ok = async (): Promise<DawResult> => ({ ok: true, changed: false, message: '', undoSteps: 0 });
  it('in the DAW: the preview is stopped', async () => {
    const stopPreview = vi.fn(ok);
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: ok, stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.stop());
    await flush();
    expect(stopPreview).toHaveBeenCalledTimes(1);
    expect(result.current.playingId).toBeNull();
    expect(result.current.stops).toBe(1);
  });
  it('while it is being asked: the preview that then lands is stopped, not left playing', async () => {
    const stopPreview = vi.fn(ok);
    let land: () => void = () => {};
    const previewTake = () => new Promise<DawResult>((resolve) => (land = () => resolve({ ok: true, changed: false, message: '', undoSteps: 0 })));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake, stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.stop());
    await act(async () => land());
    await flush();
    expect(stopPreview).toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
  });
  it('in the app: the audio is paused', async () => {
    const { result } = mount(DAW_SETUPS.builtin, {});
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).toHaveBeenCalled();
    audio.pause.mockClear();
    act(() => result.current.stop());
    expect(audio.pause).toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
  });
});

describe('without-a-daw-that-plays-the-app-plays-the-take', () => {
  it.each([
    ['the built-in recorder', DAW_SETUPS.builtin],
    ['Audacity', DAW_SETUPS.audacity],
  ])('plays the take in the app with %s and asks the DAW nothing', async (_, caps) => {
    const previewTake = vi.fn();
    const { result } = mount(caps, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(previewTake).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalled();
    expect(notices).toEqual([]);
  });
});

// #4111: a take is never silent for long when the DAW does not answer the preview, and a preview that lands late is stopped, not left beside the app.
describe('a-daw-that-does-not-answer-the-preview', () => {
  it('hands the take to the app after the deadline, saying the DAW did not answer, and offers no Retry (the take plays)', async () => {
    const previewTake = vi.fn(() => new Promise<DawResult>(() => {}));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).not.toHaveBeenCalled();
    expect(result.current.waitingId).toBe('take-1');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(notices.join(' ')).toContain('did not answer in time');
    expect(notices.join(' ')).toContain(FELL_BACK);
    expect(retries.at(-1)).toBeUndefined();
  });
  it('stops a preview the DAW answers after the deadline, once, so it does not play beside the app', async () => {
    let answer: (r: DawResult) => void = () => {};
    const stopPreview = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    expect(stopPreview).not.toHaveBeenCalled();
    answer({ ok: true, changed: false, message: '', undoSteps: 0 });
    await flush();
    expect(stopPreview).toHaveBeenCalledTimes(1);
  });
  it('says where to stop a late preview when the DAW refuses or cannot be asked to stop it', async () => {
    let answer: (r: DawResult) => void = () => {};
    const stopPreview = vi.fn().mockRejectedValue(new Error('bridge gone'));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    answer({ ok: true, changed: false, message: '', undoSteps: 0 });
    await flush();
    expect(toast).toHaveBeenLastCalledWith('REAPER was not asked to stop: bridge gone. Stop it in REAPER.', { tone: 'error' });
  });
  it('a preview answered after a newer take was pressed does not stop the newer take', async () => {
    const answers: ((r: DawResult) => void)[] = [];
    const stopPreview = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => answers.push(resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    await act(async () => {
      answers[1]!({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    const stopsBeforeOlderAnswer = stopPreview.mock.calls.length;
    await act(async () => {
      answers[0]!({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    // The newer take's preview is the DAW's one play: the older answer stops nothing, and the newer take is shown playing.
    expect(result.current.playingId).toBe('take-2');
    expect(stopPreview).toHaveBeenCalledTimes(stopsBeforeOlderAnswer);
  });
  it("an older take's preview that landed while a newer take was asked is stopped when the newer take is refused and the app plays it", async () => {
    const answers: ((r: DawResult) => void)[] = [];
    const stopPreview = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => answers.push(resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    await act(async () => {
      answers[0]!({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    const before = stopPreview.mock.calls.length;
    await act(async () => {
      answers[1]!({ ok: false, changed: false, message: 'Refused.', undoSteps: 0, refused: 'Refused.' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(stopPreview.mock.calls.length).toBeGreaterThan(before);
  });
  it('a preview answered after the page was left is stopped', async () => {
    let answer: (r: DawResult) => void = () => {};
    const stopPreview = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result, unmount } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    unmount();
    await act(async () => {
      answer({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(stopPreview).toHaveBeenCalledTimes(1);
  });
  it('a preview that ended by itself leaves no owner: an older take answering late is stopped, not left playing', async () => {
    const answers: ((r: DawResult) => void)[] = [];
    const stopPreview = vi.fn().mockResolvedValue({ ok: true, changed: false, message: '', undoSteps: 0 });
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => answers.push(resolve)), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    await act(async () => {
      answers[1]!({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    // The newer take's preview plays its length (take-2 is 90 s, a minute is played) and ends by itself.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    expect(result.current.playingId).toBeNull();
    const before = stopPreview.mock.calls.length;
    await act(async () => {
      answers[0]!({ ok: true, changed: false, message: '', undoSteps: 0 });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(stopPreview.mock.calls.length).toBeGreaterThan(before);
  });
  it('after the deadline hands the take to the app, the take is shown playing in the app and ends with its audio (not stuck in the DAW)', async () => {
    const previewTake = vi.fn(() => new Promise<DawResult>(() => {}));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    expect(result.current.playingId).toBe('take-1');
    await act(async () => {
      // The take's range ends (take-1: 2 s to 6 s of its file): the range player stops at its end.
      audio.currentTime = 99;
      audio.dispatchEvent(new Event('timeupdate'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.playingId).toBeNull();
  });
  it('a DAW refusal that comes after the deadline does not clear the take the app is playing', async () => {
    let answer: (r: DawResult) => void = () => {};
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)) });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    await act(async () => {
      answer({ ok: false, changed: false, message: 'Late.', undoSteps: 0, refused: 'Late.' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.playingId).toBe('take-1');
  });
  it('a take Stop the DAW never answers is an error toast that says where to stop it', async () => {
    const stopPreview = vi.fn(() => new Promise<DawResult>(() => {}));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: async () => ({ ok: true, changed: false, message: '', undoSteps: 0 }), stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.stop());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS);
    });
    expect(toast).toHaveBeenLastCalledWith('REAPER did not answer in time. Stop it in REAPER.', { tone: 'error' });
  });
  it('the take Stop that the DAW refuses says where to stop it', async () => {
    const stopPreview = vi
      .fn()
      .mockResolvedValue({ ok: false, changed: false, message: 'REAPER would not stop', undoSteps: 0, refused: 'REAPER would not stop' });
    const { result } = mount(DAW_SETUPS.reaper, { stopPreview });
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    act(() => result.current.stop());
    await flush();
    expect(toast).toHaveBeenLastCalledWith('REAPER would not stop. Stop it in REAPER.', { tone: 'error' });
  });
});

describe('a-late-recording-answer-stops-the-apps-take', () => {
  it('stops the app at once and says why when the refusal comes after the app took over (#4117)', async () => {
    let answer: (r: DawResult) => void = () => {};
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)) });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    expect(audio.play).toHaveBeenCalledTimes(1);
    audio.pause.mockClear();
    const stops = result.current.stops;
    answer({ ok: false, changed: false, message: 'REAPER is recording.', undoSteps: 0, refused: 'REAPER is recording.', code: 'recording' });
    await flush();
    // Counted as a stop from outside, which ends a comparison run (useTakeCompare).
    expect(result.current.stops).toBe(stops + 1);
    expect(audio.pause).toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
    expect(notices.at(-1)).toBe('REAPER is recording, so the app stopped playing. Stop recording first.');
  });
  it('replaces the "Played in the app instead" message, as an error', async () => {
    let answer: (r: DawResult) => void = () => {};
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>((resolve) => (answer = resolve)) }, undefined, true);
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS + 1);
    });
    answer({ ok: false, changed: false, message: 'REAPER is recording.', undoSteps: 0, refused: 'REAPER is recording.', code: 'recording' });
    await flush();
    const [fellBack, stopped] = toast.mock.calls.slice(-2);
    expect(fellBack).toEqual([expect.stringContaining(FELL_BACK), { topic: 'editing-take-retry' }]);
    expect(stopped).toEqual(['REAPER is recording, so the app stopped playing. Stop recording first.', { topic: 'editing-take-retry', tone: 'error' }]);
  });
});

describe('a-take-that-nothing-played-shows-play-again', () => {
  it('does not stay on Stop when the DAW hangs and then the state read says recording', async () => {
    let read: (state: { playState: string }) => void = () => {};
    const projectState = () => new Promise<{ playState: string }>((resolve) => (read = resolve));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake: () => new Promise<DawResult>(() => {}), projectState: projectState as never });
    act(() => result.current.play(LINE.takes[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PLAY_DEADLINE_MS - 1);
    });
    read({ playState: 'recording' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(audio.play).not.toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
  });
});

describe('a-recording-stops-the-take-and-the-comparison-run', () => {
  afterEach(() => act(() => setDawRecording(null)));

  it('stops the app take, counted as a stop from outside, which ends a comparison run (#4477)', async () => {
    const { result } = mount(DAW_SETUPS.builtin);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(audio.play).toHaveBeenCalled();
    const stops = result.current.stops;
    act(() => setDawRecording('REAPER'));
    expect(audio.pause).toHaveBeenCalled();
    expect(result.current.playingId).toBeNull();
    expect(result.current.stops).toBe(stops + 1);
  });
});

describe('a-take-s-own-stop-and-a-file-that-will-not-play', () => {
  it('counts a press of the playing take as a stop, so a comparison does not start the next one (#4148)', async () => {
    const { result } = mount(DAW_SETUPS.builtin);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    const stops = result.current.stops;
    act(() => result.current.play(LINE.takes[0]));
    expect(result.current.playingId).toBeNull();
    expect(result.current.stops).toBe(stops + 1);
  });

  it("says why when the app cannot play the take's file, offers Retry, and holds a comparison on it (#4079)", async () => {
    const { result } = mount(DAW_SETUPS.builtin);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    notices.length = 0;
    retries.length = 0;
    act(() => void audio.dispatchEvent(new Event('error')));
    expect(result.current.playingId).toBeNull();
    expect(result.current.waitingId).toBe('take-1');
    expect(notices).toEqual([takeUnplayable('take-1')]);
    audio.play.mockClear();
    act(() => retries[0]!());
    await flush();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(result.current.playingId).toBe('take-1');
  });
});

describe('leaving-the-page-withdraws-what-was-said-about-a-play', () => {
  it('takes down the "played in the app instead" notice with the page, so it does not follow to another one (#4082)', async () => {
    const dismissed = vi.spyOn(overlay, 'dismissTopic');
    const previewTake = vi.fn(async (): Promise<DawResult> => ({ ok: false, changed: false, message: 'REAPER is busy.', undoSteps: 0 }));
    const { result, unmount } = mount(DAW_SETUPS.reaper, { previewTake }, undefined, true);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(toast).toHaveBeenLastCalledWith(expect.stringContaining(FELL_BACK), { topic: 'editing-take-retry' });
    dismissed.mockClear();
    unmount();
    expect(dismissed).toHaveBeenCalledWith('editing-take-retry');
    dismissed.mockRestore();
  });
});

describe('a-voice-sample-takes-the-audio-from-a-take', () => {
  afterEach(() => act(() => stopSample()));

  for (const [where, caps] of [
    ['in the app', DAW_SETUPS.builtin],
    ['in the DAW', DAW_SETUPS.reaper],
  ] as const) {
    it(`stops the take ${where} and counts it, so a comparison does not play over the sample`, async () => {
      const stopPreview = vi.fn(async (): Promise<DawResult> => ({ ok: true, changed: false, message: 'Stopped.', undoSteps: 0 }));
      const previewTake = vi.fn(async (): Promise<DawResult> => ({ ok: true, changed: false, message: 'Playing.', undoSteps: 0 }));
      const { result } = mount(caps, { previewTake, stopPreview });
      act(() => result.current.play(LINE.takes[0]));
      await flush();
      const stops = result.current.stops;
      act(() => playSample('s1', { by: Symbol(), url: '/s.wav', report: () => undefined }));
      await flush();
      expect(result.current.playingId).toBeNull();
      expect(result.current.stops).toBe(stops + 1);
      expect(stopPreview).toHaveBeenCalledTimes(where === 'in the DAW' ? 1 : 0);
    });
  }
});

describe('the-audition-and-the-comparison-together', () => {
  function run() {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: createMockDawClient(DAW_SETUPS.builtin) }}>{children}</PortOverrides>
      </ApiProvider>
    );
    return renderHook(
      () => {
        const audition = useTakeAudition({ caps: DAW_SETUPS.builtin, mediaUrl: (f) => f, passageOf: () => LINE, stopChapter });
        const compare = useTakeCompare({
          passage: LINE,
          keptId: null,
          playingId: audition.playingId,
          waitingId: audition.waitingId,
          stops: audition.stops,
          onPlay: audition.play,
        });
        return { audition, compare };
      },
      { wrapper },
    );
  }

  it("the playing take's own Stop ends the run, and the next take does not start (#4148)", async () => {
    const { result } = run();
    act(() => result.current.compare.playEvery());
    await flush();
    expect(result.current.audition.playingId).toBe('take-1');
    act(() => result.current.audition.play(LINE.takes[0]));
    await flush();
    expect(result.current.compare.running).toBeNull();
    expect(result.current.audition.playingId).toBeNull();
    expect(audio.play).toHaveBeenCalledTimes(1);
  });
});

describe('a-take-starting-takes-the-audio', () => {
  it('stops a voice sample and every other player, and is stopped by one that starts (#4139)', async () => {
    const other = vi.fn();
    const leave = onPlayStart(other);
    const { result } = mount(DAW_SETUPS.builtin);
    act(() => playSample('s1', { by: Symbol(), url: '/s.wav', report: () => undefined }));
    other.mockClear();
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(samplePlayerState().status).toBe('idle');
    expect(other).toHaveBeenCalledTimes(1);
    act(() => void startingPlay());
    expect(result.current.playingId).toBeNull();
    leave();
  });

  it('says "could not be played" last when the file fails as soon as it is asked, so the fallback notice does not stand over it', async () => {
    const previewTake = vi.fn(async (): Promise<DawResult> => ({ ok: false, changed: false, message: 'REAPER is busy.', undoSteps: 0 }));
    const { result } = mount(DAW_SETUPS.reaper, { previewTake });
    audio.play.mockImplementation(async () => void audio.dispatchEvent(new Event('error')));
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(notices.at(-1)).toBe(takeUnplayable('take-1'));
  });
});

describe('where-the-take-is-while-it-plays', () => {
  /** A DAW client that lets the test stream the preview's position. */
  function streamed() {
    let tell: (position: DawPreviewPosition) => void = () => undefined;
    const previewTake = vi.fn(async (): Promise<DawResult> => ({ ok: true, changed: false, message: 'Playing.', undoSteps: 0 }));
    const subscribePreview = (on: (position: DawPreviewPosition) => void) => {
      tell = on;
      return () => undefined;
    };
    const view = mount(DAW_SETUPS.reaper, { previewTake, subscribePreview });
    const at = (takeId: string, elapsed: number, over = false) => act(() => tell({ takeId, elapsed, length: 4, over }));
    return { ...view, at };
  }

  it("follows the DAW's position for the take that plays, and ends the take when the DAW says it is over (#4083)", async () => {
    const { result, at } = streamed();
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    expect(result.current.played).toBeNull();
    at('take-1', 1.5);
    expect(result.current.played).toEqual({ seconds: 1.5, of: 4 });
    at('take-2', 3);
    at('take-2', 4, true);
    expect(result.current.playingId).toBe('take-1');
    expect(result.current.played).toEqual({ seconds: 1.5, of: 4 });
    const stops = result.current.stops;
    at('take-1', 4, true);
    expect(result.current.playingId).toBeNull();
    expect(result.current.played).toBeNull();
    // Ending by itself is not a stop: a comparison goes on to its next take.
    expect(result.current.stops).toBe(stops);
  });

  it('does not end a take on an "over" that comes before any position of this press: it is an earlier preview’s', async () => {
    const { result, at } = streamed();
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    at('take-1', 4, true);
    expect(result.current.playingId).toBe('take-1');
    at('take-1', 1);
    at('take-1', 4, true);
    expect(result.current.playingId).toBeNull();
  });

  it('starts the next play with no position, and ignores a position after a stop', async () => {
    const { result, at } = streamed();
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    at('take-1', 2);
    act(() => result.current.stop());
    at('take-1', 3);
    expect(result.current.played).toBeNull();
    act(() => result.current.play(LINE.takes[1]));
    await flush();
    expect(result.current.played).toBeNull();
  });

  it("shows the app's own position for a take the app plays, from the take's start", async () => {
    const { result } = mount(DAW_SETUPS.builtin);
    act(() => result.current.play(LINE.takes[0]));
    await flush();
    audio.currentTime = 3.25;
    act(() => void audio.dispatchEvent(new Event('timeupdate')));
    expect(result.current.played).toEqual({ seconds: 1.25, of: 4 });
  });
});
