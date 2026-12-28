// @vitest-environment jsdom
import { TAKE_JUST_ENDED } from '../toastSentences';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import { act, fireEvent, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { DawCapabilities, DawProjectState, DawTransport } from '../../../api/contracts/daw';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import type { DawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import type { NarrationApi } from '../../../types';
import { apiWithTracks, dawClientFor } from './fixtures';
import { RecordSetup } from './RecordSetup';
import { recordSetupFor } from './recordSetupModel';
import { POLL_MS, START_GUARD_MS, STOP_GUARD_MS, TAKE_TOPIC, useRecordControl, forgetAppTake, skipStartGuard } from './useRecordControl';
import { START_GUARD_SENTENCE, stoppedInDaw } from '../toastSentences';

// The Booth records with the app's own recorder through the DAW port. These drive the control over a port whose answers the test
// controls, one cell of the state matrix at a time (definition-of-done, rule 3). The host's side is bindings_booth_record_test.go.

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BUILTIN = DAW_SETUPS.builtin;
// The recorder refusing Record for a reason of its own (no capture device here): the host's sentence, and nothing to switch on.
const NO_CAPTURE = 'The built-in recorder cannot record on this computer.';
const withoutRecord = (): DawCapabilities => ({
  ...BUILTIN,
  capabilities: {
    ...BUILTIN.capabilities,
    record: { level: 'experimental', available: false, reason: 'unsupported', message: NO_CAPTURE },
  },
});
const projectState = (playState: DawProjectState['playState']): DawProjectState => ({ savedAt: null, unsavedChanges: false, playState, playPosition: 0 });

function live(initial: DawCapabilities, overrides: Partial<DawClient> = {}) {
  let onTransport: (next: DawTransport) => void = () => {};
  let state = projectState('stopped');
  const client: DawClient = {
    ...dawClientFor('builtin'),
    capabilities: async () => initial,
    projectState: async () => state,
    subscribeTransport: (listener) => ((onTransport = listener), () => {}),
    ...overrides,
  };
  return { client, transport: (next: DawTransport) => onTransport(next), setState: (next: DawProjectState) => (state = next) };
}

function hook(initial: DawCapabilities, api: NarrationApi = createMockApi(), overrides: Partial<DawClient> = {}) {
  const port = live(initial, overrides);
  const notify = vi.fn();
  const overlay = createOverlayService();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <PortOverrides clients={{ daw: port.client }}>
        <OverlayProvider service={overlay}>{children}</OverlayProvider>
      </PortOverrides>
    </ApiProvider>
  );
  return { ...port, notify, overlay, ...renderHook(() => useRecordControl({ chapterId: 'c1', notify }), { wrapper }) };
}

describe('Record with the built-in recorder', () => {
  it('needs no track: a chapter the DAW would refuse for having none can be recorded', async () => {
    const api = apiWithTracks({ c1: 'none' });
    const { result } = hook(BUILTIN, api);
    await waitFor(() => expect(result.current.capabilities).not.toBeNull());
    expect(result.current.disabled).toBe(false);
    expect(result.current.reason).toBe('');
  });

  it("says the capability's own sentence when the recorder cannot record, and offers no switch", async () => {
    const { result } = hook(withoutRecord());
    await waitFor(() => expect(result.current.disabled).toBe(true));
    expect(result.current.reason).toBe(NO_CAPTURE);
    expect(recordSetupFor(withoutRecord(), { dawFileLinked: false, launcherPath: '' })).toBeNull();
    render(
      <ApiProvider api={createMockApi()}>
        <RecordSetup capabilities={withoutRecord()} facts={{ dawFileLinked: false, launcherPath: '' }} say={vi.fn()} onSettings={vi.fn()} onChanged={vi.fn()} />
      </ApiProvider>,
    );
    expect(screen.queryByRole('button', { name: /Record is switched off/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on Record' })).toBeNull();
  });

  it("shows the host's refusal of a start (no microphone, a blocked device) and records nothing", async () => {
    const recordStart = vi.fn(async () => ({ ok: false, changed: false, message: 'No microphone found.', undoSteps: 0, refused: 'No microphone found.' }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStart });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    expect(result.current.reason).toBe('No microphone found.');
  });

  it('a host call that fails says so and the take is not claimed', async () => {
    const { result } = hook(BUILTIN, createMockApi(), {
      recordStart: async () => {
        throw new Error('the host went away');
      },
    });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    expect(result.current.reason).toMatch(/^Record did not start: the host went away/);
  });

  it('rapid double-fire starts one take', async () => {
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStart });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(async () => {
      await Promise.all([result.current.toggle(), result.current.toggle()]);
    });
    expect(recordStart).toHaveBeenCalledTimes(1);
    expect(result.current.recording).toBe(true);
  });

  it('a second press right after a take started is not a Stop: it is ignored and says why (issue 2202)', async () => {
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result, notify } = hook(BUILTIN, createMockApi(), { recordStart, recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(true);
    await act(() => result.current.toggle());
    expect(recordStop).not.toHaveBeenCalled();
    expect(result.current.recording).toBe(true);
    expect(notify).toHaveBeenCalledWith(START_GUARD_SENTENCE, 'daw-start-guard');
  });

  // #3633: Stop and Record are one button, so the second click of a double click on Stop lands on Record. A stopped take must never restart that way.
  it('a press right after a Stop is not a Record: a double click on Stop stops once and starts nothing (#3633)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result, notify } = hook(BUILTIN, createMockApi(), { recordStart, recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    await act(() => result.current.toggle());
    await act(() => result.current.toggle());
    expect(recordStop).toHaveBeenCalledTimes(1);
    expect(recordStart).toHaveBeenCalledTimes(1);
    expect(result.current.recording).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it('Record works again once the stop guard has passed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStart, recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STOP_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    expect(recordStart).toHaveBeenCalledTimes(2);
    expect(result.current.recording).toBe(true);
  });

  it("a stop the app's own recorder refuses (no take was left) still guards the echo: that click is not a Record", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: false, changed: false, message: 'The DAW did not stop recording.', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStart, recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    await act(() => result.current.toggle());
    expect(recordStop).toHaveBeenCalledTimes(1);
    expect(recordStart).toHaveBeenCalledTimes(1);
  });

  it('a system clock set back after a stop does not hold Record off for as long as it was set back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStart = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStart, recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    vi.setSystemTime(Date.now() - 3_600_000);
    await act(() => result.current.toggle());
    expect(recordStart).toHaveBeenCalledTimes(2);
  });

  it('a Stop after the start guard has passed stops the take', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    expect(recordStop).toHaveBeenCalledTimes(1);
    expect(result.current.recording).toBe(false);
  });

  it("a take that ends by itself (the microphone unplugged) is said with the recorder's reason, and Record is ready again", async () => {
    const api = createMockApi({}, { recording: { engine: 'builtin', lastTakeFailed: true } });
    const { result, transport, notify } = hook(BUILTIN, api);
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    act(() => transport({ playing: false, recording: true }));
    act(() => transport({ playing: false, recording: false }));
    await waitFor(() => expect(result.current.recording).toBe(false));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    const [sentence, topic] = notify.mock.calls[0];
    expect(topic).toBe(TAKE_TOPIC);
    expect(sentence).toBe(stoppedInDaw('Built-in', 'Analogue 1 + 2 (Focusrite USB Audio) stopped delivering audio'));
    expect(sentence).toMatch(/stopped delivering audio\. The take ended\. Its audio is kept in the project's Recordings folder/);
    expect(result.current.disabled).toBe(false);
  });

  it('a take that ends by itself is still said when the recorder cannot be asked why', async () => {
    const api = createMockApi({ recorderState: async () => Promise.reject(new Error('gone')) } as Partial<NarrationApi>);
    const { result, transport, notify } = hook(BUILTIN, api);
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    act(() => transport({ playing: false, recording: true }));
    act(() => transport({ playing: false, recording: false }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(stoppedInDaw('Built-in'), TAKE_TOPIC));
  });

  it('a window that reloads mid-take takes the take back: it is the app\'s own, not "already recording elsewhere"', async () => {
    const port = live(BUILTIN);
    port.setState(projectState('recording'));
    const notify = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: port.client }}>{children}</PortOverrides>
      </ApiProvider>
    );
    const { result } = renderHook(() => useRecordControl({ chapterId: 'c1', notify }), { wrapper });
    await waitFor(() => expect(result.current.recording).toBe(true));
    expect(result.current.reason).toBe('');
  });

  it('a take this window stopped is not taken back by a project state that still says recording', async () => {
    const port = live(BUILTIN);
    port.setState(projectState('recording'));
    const notify = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw: port.client }}>{children}</PortOverrides>
      </ApiProvider>
    );
    const { result } = renderHook(() => useRecordControl({ chapterId: 'c1', notify }), { wrapper });
    // Opened mid-take: the take is taken back, and Stop ends it.
    await waitFor(() => expect(result.current.recording).toBe(true));
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    port.setState(projectState('recording'));
    act(() => window.dispatchEvent(new Event('focus')));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.recording).toBe(false);
    expect(result.current.reason).toBe('');
  });

  it('the transport push a deliberate Stop causes is not a take that ended by itself', async () => {
    let push: (t: DawTransport) => void = () => {};
    const { result, notify, transport } = hook(BUILTIN, createMockApi(), {
      recordStop: async () => {
        push({ playing: false, recording: false });
        return { ok: true, changed: true, message: '', undoSteps: 0 };
      },
    });
    push = transport;
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    act(() => transport({ playing: false, recording: true }));
    skipStartGuard();
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a refused Stop ("not recording") ends the take here instead of leaving Stop up', async () => {
    const { result } = hook(BUILTIN, createMockApi(), {
      recordStop: async () => ({
        ok: false,
        changed: false,
        message: 'not recording',
        undoSteps: 0,
        refused: 'The built-in recorder is not recording, so nothing was stopped.',
      }),
    });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    skipStartGuard();
    await act(() => result.current.toggle());
    expect(result.current.recording).toBe(false);
    expect(result.current.reason).toMatch(/not recording/);
  });

  it('keeps the take while the host says it is recording, however long it runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result, setState } = hook(BUILTIN);
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    setState(projectState('recording'));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 5 + 100));
    expect(result.current.recording).toBe(true);
  });

  it('a recorder that goes quiet during a take never claims the take is still running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result, notify } = hook(BUILTIN, createMockApi(), {
      projectState: async () => {
        throw new Error('the host did not answer');
      },
    });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3 + 100));
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Can't tell whether the built-in recorder is still recording/));
  });
});

describe('the window after a stop outlives the page that opened it (#3633)', () => {
  it('a Booth remounted inside the window (a chapter change, leaving and coming back) still ignores a double press of that Stop', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const first = hook(BUILTIN, createMockApi());
    await waitFor(() => expect(first.result.current.disabled).toBe(false));
    await act(() => first.result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => first.result.current.toggle());
    first.unmount();
    const second = hook(BUILTIN, createMockApi());
    await waitFor(() => expect(second.result.current.disabled).toBe(false));
    expect(second.result.current.echoesStop()).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STOP_GUARD_MS + 10);
    });
    expect(second.result.current.echoesStop()).toBe(false);
  });
});

describe('which press after a stop is ignored (#5027, UI review of #5028)', () => {
  const stopped = async (how?: { automatic: boolean }) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = hook(BUILTIN, createMockApi());
    await waitFor(() => expect(view.result.current.disabled).toBe(false));
    await act(() => view.result.current.toggle());
    await act(async () => void (await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10)));
    if (!how) fireEvent.click(document.body, { detail: 1 });
    await act(() => view.result.current.toggle(undefined, how));
    expect(view.result.current.recording).toBe(false);
    return view;
  };
  const after = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const click = (view: Awaited<ReturnType<typeof stopped>>, detail = 1) => {
    fireEvent.click(document.body, { detail });
    return view.result.current.echoesStop();
  };
  const key = (view: Awaited<ReturnType<typeof stopped>>, extra: { repeat?: boolean } = {}) => {
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space', ...extra });
    return view.result.current.echoesStop();
  };

  it('a take that ended by itself: a click or a key aimed at Stop a moment later starts nothing, and one after the window does', async () => {
    const view = await stopped({ automatic: true });
    await after(400);
    expect(click(view)).toBe(true);
    // Raised as the answer to the press, so it stands in front of "Check this recording…" at 960 (design review).
    expect(view.overlay.getSnapshot().toasts.find((t) => t.text === TAKE_JUST_ENDED)).toMatchObject({ answer: true });
    await after(300);
    expect(key(view)).toBe(true);
    await after(STOP_GUARD_MS);
    expect(click(view)).toBe(false);
  });

  it("the narrator's own click on Stop holds nothing off: not a new click, nor a take key", async () => {
    const view = await stopped();
    await after(100);
    expect(click(view)).toBe(false);
    expect(key(view)).toBe(false);
  });

  it('a held key starts nothing however long after; once let go, a click from a screen reader is a press of its own', async () => {
    const view = await stopped();
    await after(5_000);
    expect(key(view, { repeat: true })).toBe(true);
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    await after(10);
    expect(click(view, 0)).toBe(false);
  });
});

describe('a press handled late (#3633)', () => {
  it('the second click of a double click on Stop is the echo even when a busy page handles it after the guard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const { result } = hook(BUILTIN, createMockApi(), { recordStop });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    // The click was made right after the stop, but is handled STOP_GUARD_MS + 500 later.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STOP_GUARD_MS + 500);
    });
    const asked = (age: number): boolean => {
      let answer = false;
      const listen = () => {
        answer = result.current.echoesStop();
      };
      document.addEventListener('click', listen, { once: true });
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(click, 'timeStamp', { value: performance.now() - age });
      document.body.dispatchEvent(click);
      return answer;
    };
    expect(asked(STOP_GUARD_MS + 450)).toBe(true);
    // A press really made after the guard is not an echo.
    expect(asked(0)).toBe(false);
  });

  it('a press handled many seconds late (an 11 s freeze) is still the echo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = hook(BUILTIN, createMockApi());
    await waitFor(() => expect(result.current.disabled).toBe(false));
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_GUARD_MS + 10);
    });
    await act(() => result.current.toggle());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });
    let answer = false;
    document.addEventListener('click', () => (answer = result.current.echoesStop()), { once: true });
    const click = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(click, 'timeStamp', { value: performance.now() - 10_900 });
    document.body.dispatchEvent(click);
    expect(answer).toBe(true);
  });
});

describe('the second half of a click-through (#4268)', () => {
  /** Whether a press of `type` made on the body is a take key, asked as a handler of that event would; `detail` is the click count of a click. */
  const asked = (result: { current: { echoesStop: () => boolean } }, type: 'click' | 'keydown', detail = 1) => {
    // `stopped`: the click never reaches the page (`dialogClosed.ts`: the second click of a double click on a control that has gone).
    let answer: boolean | 'stopped' = 'stopped';
    const listen = () => {
      answer = result.current.echoesStop();
    };
    document.addEventListener(type, listen, { once: true });
    document.body.dispatchEvent(
      type === 'click' ? new MouseEvent('click', { bubbles: true, detail }) : new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    return answer;
  };
  const clickOnControl = (stays: boolean) => {
    const control = document.createElement('button');
    document.body.append(control);
    control.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    if (!stays) control.remove();
    return control;
  };
  const mounted = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = hook(BUILTIN, createMockApi());
    await waitFor(() => expect(result.current.disabled).toBe(false));
    return result;
  };

  it('the second click of a double click on a control that opened the Booth and has gone is not a take press; a single click, or a late one, is', async () => {
    const result = await mounted();
    clickOnControl(false);
    expect(asked(result, 'click', 2)).toBe('stopped');
    // A triple click: the control that left began the count.
    expect(asked(result, 'click', 3)).toBe('stopped');
    clickOnControl(false);
    expect(asked(result, 'click', 1)).toBe(false);
    // A slow double click (the system allows up to 900 ms) is still one; an old click is not.
    clickOnControl(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(asked(result, 'click', 2)).toBe('stopped');
    clickOnControl(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(asked(result, 'click', 2)).toBe(false);
  });

  it('a click a busy page handled late is aged from when it was made: a key a second after it is not the same gesture (#4268)', async () => {
    const result = await mounted();
    const control = document.createElement('button');
    document.body.append(control);
    const click = new MouseEvent('click', { bubbles: true, detail: 1 });
    // Made 900 ms ago, handled now.
    Object.defineProperty(click, 'timeStamp', { value: performance.now() - 900 });
    control.dispatchEvent(click);
    control.remove();
    expect(asked(result, 'keydown')).toBe(false);
  });

  it('a key at once after such a click is not a take key; a key a moment later, or after a control that stays, is', async () => {
    const result = await mounted();
    clickOnControl(false);
    expect(asked(result, 'keydown')).toBe(true);
    clickOnControl(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    // The narrator's own press, even right after a menu item went (nothing stands after the gesture).
    expect(asked(result, 'keydown')).toBe(false);
    const stays = clickOnControl(true);
    expect(asked(result, 'keydown')).toBe(false);
    stays.remove();
  });
});
