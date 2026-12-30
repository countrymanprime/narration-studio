// @vitest-environment jsdom
// #3666: a take the narrator starts in the DAW itself, with the right project open and the chapter's lane armed, is followed like the app's own:
// the listening starts, Record becomes Stop, and the DAW is never asked to stop it, roll it or move. The same take with another lane armed is not followed.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../../../api/uiLog', () => ({ logUi: vi.fn() }));

import type { DawProjectState, DawTransport } from '../../../api/contracts/daw';
import type { DawRecordStart } from '../../../ports/daw';
import type { ReadAloudReaperStatus } from '../../../api/contracts/teleprompter';
import { createOverlayService } from '../../../overlay/overlayService';
import type { TeleprompterEvent, TeleprompterState } from '../../../api/contracts/teleprompter';
import type { NarrationApi } from '../../../types';
import { forgetListeningClaims } from '../listening/listeningClaims';
import { claimHostTake, noteHostTake, forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

beforeEach(() => {
  forgetAppTake();
  forgetListeningClaims();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

// The reads the Booth resolves its microphone from. A press made before they are in is refused with "The microphone is still being read" (by design, for up to
// 3 s), so a test that presses Record waits for them: on a loaded machine the button is enabled well before they answer (#4389).
const MIC_READS = ['settingsForScope', 'teleprompterDevices', 'dawChoice', 'teleprompterReaperInput'] as const;
/** The last mounted page's answers to `MIC_READS`, by name. */
let micReads = new Map<string, unknown>();

/** The router from inside it: a chapter link, as one elsewhere in the app would make it. */
const driver = { go: (_to: string): void => undefined };
function Driver() {
  const navigateTo = useNavigate();
  driver.go = (to) => void navigateTo(to);
  return null;
}

function mount(
  status: ReadAloudReaperStatus,
  {
    alreadyRecording = false,
    sameProject = true,
    holdStart = false,
    projectFails = false,
    search,
    hereFor,
    takeChapterId,
    micAfter = 0,
  }: {
    alreadyRecording?: boolean;
    sameProject?: boolean;
    holdStart?: boolean;
    projectFails?: boolean;
    search?: string;
    hereFor?: string;
    takeChapterId?: string;
    /** How late `teleprompterDevices` answers (ms): the microphone is still being read when the take starts. */
    micAfter?: number;
  } = {},
) {
  const armRefusal = 'REAPER is recording. Stop recording first.';
  let recording = alreadyRecording;
  let laneStatus = status;
  const listeners = new Set<(next: DawTransport) => void>();
  const base = dawFor('reaper');
  const recordStop = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  // The app's own Record press, answered only when the test says (`holdStart`): the start is out meanwhile.
  const recordStart = vi.fn(() =>
    holdStart ? new Promise<DawRecordStart>(() => {}) : Promise.resolve<DawRecordStart>({ ok: true, changed: true, message: '', undoSteps: 0 }),
  );
  const roll = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const daw = {
    ...base,
    subscribeTransport: (listener: (next: DawTransport) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
    projectState: async (): Promise<DawProjectState> => {
      if (projectFails) throw new Error('no answer');
      return {
        savedAt: null,
        unsavedChanges: false,
        playState: recording ? 'recording' : 'stopped',
        playPosition: 3,
      };
    },
    recordStop,
    recordStart,
    roll,
  };
  const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
  const events = new Set<(event: TeleprompterEvent) => void>();
  const states = new Set<(state: TeleprompterState) => void>();
  // As the host answers an arm while a take it did not start runs: refused (the page test's default stub always succeeds).
  const dawReleaseBoothMonitor = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const dawArmBoothVoice = vi.fn(async () =>
    recording ? { ok: false, changed: false, message: armRefusal, refused: armRefusal, undoSteps: 0 } : { ok: true, changed: true, message: '', undoSteps: 0 },
  );
  const dawGoToChapter = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const api = pageApi({
    subscribeTeleprompterEvent: (on: (event: TeleprompterEvent) => void) => (events.add(on), () => void events.delete(on)),
    subscribeTeleprompterState: (on: (state: TeleprompterState) => void) => (states.add(on), () => void states.delete(on)),
    teleprompterStart,
    dawArmBoothVoice,
    dawReleaseBoothMonitor,
    dawGoToChapter,
    readAloudReaperState: async (chapterId: string) => ({
      status: recording ? (hereFor && chapterId !== hereFor ? 'recording_elsewhere' : laneStatus) : 'ready',
      message: '',
      trackGuid: '{T}',
      armedCount: 1,
      playing: recording,
      recording,
    }),
    bootstrap: async () => ({
      ...(await pageApi().bootstrap()),
      dawFileLinked: true,
      dawReachable: true,
      dawProjectMatches: sameProject,
      ...(takeChapterId ? { takeChapterId } : {}),
    }),
  } as Partial<NarrationApi>);
  micReads = new Map();
  const reads = micReads;
  for (const name of MIC_READS) {
    const answer = (api[name] as (...args: unknown[]) => unknown).bind(api);
    Object.assign(api, {
      [name]: (...args: unknown[]) => {
        const out =
          micAfter && name === 'teleprompterDevices' ? new Promise((resolve) => setTimeout(resolve, micAfter)).then(() => answer(...args)) : answer(...args);
        reads.set(name, out);
        return out;
      },
    });
  }
  const navigate = vi.fn();
  const overlay = createOverlayService();
  const dismissUndo = vi.spyOn(overlay, 'dismissUndo');
  render(
    <BoothHost api={api} daw={daw} journal={newJournal()} overlay={overlay} search={search}>
      <BoothNextPage hasManuscript navigate={navigate} />
      <Driver />
    </BoothHost>,
  );
  /** The DAW stops and says so, from inside a host call: no `act` of its own, as the press that made the call is in one. */
  const stopsItself = () => {
    recording = false;
    listeners.forEach((listener) => listener({ playing: false, recording: false, position: 3 }));
  };
  /** The narrator presses Record or Stop in the DAW itself. */
  const inDaw = (on: boolean) =>
    act(async () => {
      recording = on;
      listeners.forEach((listener) => listener({ playing: on, recording: on, position: 3 }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  /** The listening session's own pushes, as the sidecar sends them. */
  const session = {
    state: (state: Partial<TeleprompterState>) =>
      act(async () => states.forEach((on) => on({ phase: 'running', message: '', engine: 'whisper', chapter: 'c1', script: null, position: null, ...state }))),
    event: (event: TeleprompterEvent) => act(async () => events.forEach((on) => on(event))),
  };
  /** What the host answers for the lane from now on, and a window focus, which makes the Booth ask again. */
  const lane = (next: ReadAloudReaperStatus) =>
    act(async () => {
      laneStatus = next;
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
  return {
    lane,
    navigate,
    session,
    recordStart,
    inDaw,
    stopsItself,
    teleprompterStart,
    recordStop,
    roll,
    dawGoToChapter,
    dawArmBoothVoice,
    dawReleaseBoothMonitor,
    overlay,
    dismissUndo,
  };
}

const ready = async () => {
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(() => expect([...micReads.keys()].sort()).toEqual([...MIC_READS].sort()));
  await act(async () => void (await Promise.all(micReads.values())));
};
const stopShown = () => waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());

describe("a take pressed in the app leaves the last take's message alone (intent A5)", () => {
  it('only a take the DAW started takes the previous "Take saved" and its Undo away', async () => {
    const { dismissUndo } = mount('recording_here');
    await ready();
    // The chapter's text is up: the page's own "chapter changed" dismissal has run, so what is counted below is the take's.
    await screen.findByText('Nobody', { exact: false });
    await act(async () => void (await Promise.resolve()));
    dismissUndo.mockClear();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await stopShown();
    expect(dismissUndo).not.toHaveBeenCalled();
  });
});

describe('a page for another chapter does not drop the claim of the chapter the take began in (QA B3)', () => {
  it("the app's own take on c1: c2 sees REAPER recording elsewhere and cannot stop it; back on c1 it is the app's and Stop reaches REAPER", async () => {
    const first = mount('recording_here', { hereFor: 'c1' });
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await stopShown();
    cleanup();

    const other = mount('recording_here', { alreadyRecording: true, hereFor: 'c1', search: '?chapter=c2' });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 150))));
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
    expect(other.recordStop).not.toHaveBeenCalled();
    cleanup();

    const back = mount('recording_here', { alreadyRecording: true, hereFor: 'c1', search: '?chapter=c1' });
    await stopShown();
    skipStartGuard();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Stop$/ })));
    await waitFor(() => expect(back.recordStop).toHaveBeenCalledTimes(1));
    expect(first.recordStop).not.toHaveBeenCalled();
  });
});

describe("a host that still names a take whose end it never heard: the next take in REAPER is not the app's (#4769)", () => {
  const narratorsTake = async (inDaw: (on: boolean) => Promise<void>, recordStop: ReturnType<typeof vi.fn>) => {
    await inDaw(true);
    await stopShown();
    skipStartGuard();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Stop$/ })));
    // Stopped as the DAW's take, not as the app's.
    await waitFor(() => expect(recordStop).toHaveBeenCalledExactlyOnceWith(true));
  };

  it('after a take pressed here ends unheard', async () => {
    const { inDaw, recordStop } = mount('recording_here', { takeChapterId: 'c1' });
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await stopShown();
    // REAPER records the app's take, then goes on to not recording with no record-ended event.
    await inDaw(true);
    await inDaw(false);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
    await narratorsTake(inDaw, recordStop);
  });

  it('after a reload that saw the chapter with REAPER not recording', async () => {
    noteHostTake();
    const { inDaw, recordStop } = mount('recording_here', { takeChapterId: 'c1' });
    await ready();
    await narratorsTake(inDaw, recordStop);
  });
});

describe("a page reloaded during the app's own take (#4769)", () => {
  // `claimed`: the shell took the take back at its first Bootstrap. Not claimed: the start was still out then, and the Booth's own read learns it.
  for (const claimed of [true, false]) {
    it(`follows the take as its own and Stop reaches REAPER${claimed ? '' : ', also when the host held it only after the page loaded'}`, async () => {
      if (claimed) claimHostTake('c1', undefined, dawFor('reaper'));
      const { recordStop } = mount('recording_here', { alreadyRecording: true, takeChapterId: 'c1' });
      await stopShown();
      skipStartGuard();
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Stop$/ })));
      await waitFor(() => expect(recordStop).toHaveBeenCalledTimes(1));
    });
  }
});

describe('a take the Booth stopped following did not end (QA round 5 B2)', () => {
  it('says it stopped listening, offers no check and no end, and follows the take again when its lane answers again', async () => {
    const { inDaw, lane } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();

    await lane('recording_elsewhere');
    const said = 'REAPER is recording another track now, so the Booth stopped listening.';
    await waitFor(() => expect(screen.getByText(said)).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
    // Nothing says the take ended, and no recording check is offered for it.
    expect(screen.queryByText(/The take ended/)).toBeNull();
    expect(screen.queryByText(/Check this recording/)).toBeNull();

    await lane('recording_here');
    await stopShown();
    await waitFor(() => expect(screen.queryByText(said)).toBeNull());
  });
});

describe('a Booth whose transport read fails (QA R6)', () => {
  it('still arms the chapter once: a failed read is not waited for for ever', async () => {
    const { dawArmBoothVoice } = mount('ready', { projectFails: true });
    await waitFor(() => expect(dawArmBoothVoice).toHaveBeenCalledTimes(1));
  });
});

describe('a Booth opened during a take REAPER started (QA B3)', () => {
  it('asks no arm and says nothing about a refusal; the arm is asked once when the take ends', async () => {
    const { inDaw, dawArmBoothVoice } = mount('recording_here', { alreadyRecording: true });
    await stopShown();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 80))));
    expect(dawArmBoothVoice).not.toHaveBeenCalled();
    expect(screen.queryByText(/already recording|is recording\. Stop recording first/i)).toBeNull();

    await inDaw(false);
    await waitFor(() => expect(dawArmBoothVoice).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/is recording\. Stop recording first/i)).toBeNull();
  });
});

describe('around a take REAPER started (QA B4, A4)', () => {
  it("Escape while the app's own start is out, after a REAPER take ended, asks about the start, not about a take REAPER keeps (B4)", async () => {
    const { inDaw } = mount('recording_here', { holdStart: true });
    await ready();
    await inDaw(true);
    await stopShown();
    await inDaw(false);
    await ready();
    // A press right after a take the DAW ended is inside the stop window (#4261): the narrator waits a moment.
    skipStartGuard();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    expect(await screen.findByText('Leave while a take is starting?')).toBeTruthy();
    expect(screen.queryByText('Leave the Booth?')).toBeNull();
  });

  it('the chapter controls say a followed take is stopped first, as for any take (A1, #5052)', async () => {
    const { inDaw } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();
    expect(screen.getByRole('group', { name: 'Not while recording. Stop the take first.' }).tabIndex).toBe(0);
    expect(screen.queryByRole('group', { name: /started this take/ })).toBeNull();
  });

  it('a chapter link during a followed take asks to stop it; "Stop and open" stops it and shows the next chapter (A2, #5052)', async () => {
    const { inDaw, recordStop, dawGoToChapter, dawArmBoothVoice, dawReleaseBoothMonitor } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();
    dawGoToChapter.mockClear();
    dawArmBoothVoice.mockClear();

    await act(async () => driver.go('/booth?chapter=c2'));
    skipStartGuard();
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and open' })));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));

    expect(recordStop).toHaveBeenCalledExactlyOnceWith(true);
    expect(dawGoToChapter).not.toHaveBeenCalled();
    expect(dawArmBoothVoice).not.toHaveBeenCalled();
    expect(dawReleaseBoothMonitor).not.toHaveBeenCalled();
  });

  it('at the end of the chapter the listening ends, nothing is sent to REAPER, and the page keeps REC and Stop until REAPER stops (A4)', async () => {
    const { inDaw, recordStop, session } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();
    await session.state({});
    await session.event({ type: 'position', read: 30, committed: 30, status: 'done', jump: null, skipped: null });
    await session.state({ phase: 'stopped', message: 'Stopped at the end of the chapter.' });
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));

    expect(recordStop).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy();
    expect(screen.getAllByText(/REC/).length).toBeGreaterThan(0);

    await inDaw(false);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
  });
});

describe('a take started in the DAW', () => {
  it("starts the listening, shows Stop, the REC pill and the clock, and ends with the DAW's own stop", async () => {
    const { inDaw, teleprompterStart, recordStop, dismissUndo } = mount('recording_here');
    await ready();

    await inDaw(true);

    await stopShown();
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
    // The pill says whose take it is, before any key is pressed.
    expect(screen.getByText('REC · REAPER', { exact: true })).toBeTruthy();
    expect(screen.getAllByText(/\d\d:\d\d/).length).toBeGreaterThan(0);
    // The last take's "Take saved" and Undo are about a take that is over.
    expect(dismissUndo).toHaveBeenCalled();
    expect(recordStop).not.toHaveBeenCalled();

    await inDaw(false);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    expect(recordStop).not.toHaveBeenCalled();
    // The status for a take the Booth only followed says it ended there, not that this window recorded it (UX 8).
    expect(screen.queryByText(/Stopped\. Recorded/)).toBeNull();
    expect(screen.getAllByText('The take ended in REAPER.').length).toBeGreaterThan(0);
  });

  it('is not listened to when another lane is armed: Record says REAPER is recording elsewhere, and says why', async () => {
    const { inDaw, teleprompterStart } = mount('recording_elsewhere');
    await ready();

    await inDaw(true);

    await waitFor(() => expect(screen.getAllByText(/recording elsewhere/i).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Recording setup/ }).getAttribute('aria-label')).toMatch(/recording elsewhere/);
  });

  it('with another project open the dialog says so, and that REAPER is recording', async () => {
    const { inDaw, teleprompterStart } = mount('recording_here', { sameProject: false });
    await ready().catch(() => {});
    await inDaw(true);
    await waitFor(() => expect(screen.getAllByText(/different project open/i).length).toBeGreaterThan(0));
    expect(teleprompterStart).not.toHaveBeenCalled();
  });

  it('leaving asks "Stop recording?"; Stay sends the DAW nothing (#5052)', async () => {
    const { inDaw, recordStop } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();

    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    expect(await screen.findByText('Stop recording?')).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Stay|Keep recording/ })));
    expect(recordStop).not.toHaveBeenCalled();
  });

  it('"Stop and leave" on that question stops the take, once, and leaves (#5052)', async () => {
    const { inDaw, recordStop, navigate } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();

    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    skipStartGuard();
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and leave' })));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    cleanup();
    expect(recordStop).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('"Stop and leave" on a take the app thinks is its own, refused as not the app\'s, is asked again as the narrator\'s stop (#5052)', async () => {
    const { recordStop, navigate } = mount('recording_here');
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await stopShown();
    const answers = recordStop as unknown as ReturnType<typeof vi.fn<(dawTake?: boolean) => Promise<object>>>;
    const done = { ok: true, changed: true, message: '', undoSteps: 0 };
    answers.mockImplementation(async (dawTake) => (dawTake ? done : { ...done, ok: false, changed: false, message: 'Not ours.', notOurs: true }));

    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    skipStartGuard();
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Stop and leave' })));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    cleanup();
    expect(answers.mock.calls).toEqual([[false], [true]]);
  });

  it('R asks the DAW nothing and says where to roll; Stop stops the take (#5052)', async () => {
    const { inDaw, roll, recordStop, stopsItself } = mount('recording_here');
    await ready();
    await inDaw(true);
    await stopShown();

    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    expect(await screen.findByText('Stop this take first, then roll again.')).toBeTruthy();
    expect(roll).not.toHaveBeenCalled();

    skipStartGuard();
    // As the host does it: the DAW has stopped, and said so, by the time the stop is answered.
    recordStop.mockImplementationOnce(async () => {
      stopsItself();
      return { ok: true, changed: true, message: '', undoSteps: 0 };
    });
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Stop$/ })));
    await waitFor(() => expect(recordStop).toHaveBeenCalledExactlyOnceWith(true));
    // The narrator's own Stop: the take is told as one of their own, not as one that ended in the DAW.
    await waitFor(() => expect(screen.getAllByText(/Stopped\. Recorded/).length).toBeGreaterThan(0));
    expect(screen.queryByText('The take ended in REAPER.')).toBeNull();
    await waitFor(() => expect(screen.queryByText('Stop this take first, then roll again.')).toBeNull());
  });

  it('opened while REAPER already records: the DAW is not moved and no stop-first refusal shows (QA B6)', async () => {
    const { dawGoToChapter, teleprompterStart } = mount('recording_here', { alreadyRecording: true });
    await stopShown();
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    expect(dawGoToChapter).not.toHaveBeenCalled();
    expect(screen.queryByText(/Stop recording first/)).toBeNull();
  });

  it('a take that started before the microphone was read is listened to once it answers (#4430)', async () => {
    const { teleprompterStart } = mount('recording_here', { alreadyRecording: true, micAfter: 400 });
    await stopShown();
    expect(teleprompterStart).not.toHaveBeenCalled();
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });
});
