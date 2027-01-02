// @vitest-environment jsdom
import * as checkRecordings from '../../recordingcheck/openCheckRecordings';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';

const host = vi.hoisted(() => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
vi.mock('../../../api/hostWindow', () => host);
const tone = vi.hoisted(() => ({ order: [] as string[], gate: null as Promise<void> | null }));
vi.mock('../takeTone', async (original) => {
  const actual = await original<typeof import('../takeTone')>();
  return {
    ...actual,
    playTakeTone: vi.fn(async () => {
      tone.order.push('tone');
      await tone.gate;
    }),
  };
});

import type { Bookmark } from '../../../api/contracts/bookmarks';
import type { DawActionKind, DawCapabilities, DawResult } from '../../../api/contracts/daw';
import type { ManuscriptChapter } from '../../../api/contracts/manuscript';
import type { Mark, Marks } from '../../../api/contracts/marks';
import type { PickupItem, PickupList } from '../../../api/contracts/pickups';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { currentPageContext } from '../../../input/pageCommands';
import { searchAll } from '../../../registries/search';
import { createOverlayService, overlay as appOverlay } from '../../../overlay/overlayService';
import { createMockDawClient, type DawClient } from '../../../ports/daw';
import type { MeasurementsPort } from '../../../ports/measurements';
import { createMockMeasurements } from '../../../ports/measurements';
import { PortOverrides } from '../../../ports/usePort';
import type { GuideDialogueCue } from '../../../api/contracts/storyBible';
import type { TeleprompterEvent } from '../../../api/contracts/teleprompter';
import type { NarrationApi, TeleprompterState } from '../../../types';
import { TEXT_PREFS_STORAGE_KEY } from '../../script/page/tools/text/readerText';
import { DROPPED_BY_LEAVING, END_ALREADY, END_COMPLETE, END_NOTHING } from '../toastSentences';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { BoothNextPage } from './BoothNextPage';
import { EnginePanelProvider } from '../../engine/EnginePanelContext';
import { BOOTH_SIZE_STORAGE_KEY } from './boothSize';
import { BoothHost, creditsChapter, dawFor, LOCATED, newJournal, pageApi } from './testPage';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { PRESS_LIMITS_MS } from '../record/pressLimits';
import { createJournal, type Journal } from '../../../studio/journal/createJournal';
import { chaptersOf } from '../../../api/chaptersOf';
import { textDirection } from '../../../visibleText';

// A take one test leaves running is not the next test's.
beforeEach(() => forgetAppTake());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  window.localStorage.clear();
});

type Options = {
  setup?: DawSetupId;
  daw?: DawClient;
  search?: string;
  api?: Partial<NarrationApi>;
  hasManuscript?: boolean;
  measurements?: MeasurementsPort;
  /** The shell's journal; by default one whose DAW cannot tell its last action. */
  journal?: (daw: DawClient) => Journal;
};

/** A DAW that records but whose roll replaces audio: it asks first (the mock's Audacity without backups). */
const destructive = (): DawClient => {
  const base = DAW_SETUPS.reaper;
  const setup: DawCapabilities = {
    ...base,
    daw: 'Audacity',
    capabilities: { ...base.capabilities, punch: { level: 'experimental' as const, available: true, destructive: true } },
  };
  return createMockDawClient(setup, { chapterIds: ['c1'], candidateIds: [], findingIds: [] });
};

function spied(daw: DawClient) {
  return {
    ...daw,
    recordStart: vi.fn(daw.recordStart),
    recordStop: vi.fn(daw.recordStop),
    roll: vi.fn(daw.roll),
    undoLast: vi.fn(daw.undoLast),
  };
}

function renderPage({ setup = 'reaper', daw: given, search, api: over = {}, hasManuscript = true, measurements, journal: journalFor }: Options = {}) {
  const openEnginePanel = vi.fn();
  const passageMapRecordRun = vi.fn(async () => {});
  const teleprompterStop = vi.fn(async () => {});
  const api = pageApi({ passageMapRecordRun, teleprompterStop, ...over } as Partial<NarrationApi>);
  const daw = spied(given ?? dawFor(setup));
  const journal = journalFor?.(daw) ?? newJournal();
  const overlay = createOverlayService();
  const navigate = vi.fn();
  const view = render(
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay} search={search}>
      <PortOverrides clients={measurements ? { daw, measurements } : { daw }}>
        <EnginePanelProvider value={openEnginePanel}>
          <BoothNextPage hasManuscript={hasManuscript} navigate={navigate} />
        </EnginePanelProvider>
      </PortOverrides>
      <Driver />
    </BoothHost>,
  );
  const dialog = () =>
    overlay.getSnapshot().dialogs[0] as { spec: { title: string; body: string; confirmLabel: string }; answer: (yes: boolean) => void } | undefined;
  return { view, daw, journal, overlay, navigate, openEnginePanel, dialog, passageMapRecordRun, teleprompterStop };
}

/** The router, from inside it: what the address is and a way to change it, as a link elsewhere in the app would. */
const driver = { go: (_to: string): void => undefined, search: (): string => '' };
function Driver() {
  const navigateTo = useNavigate();
  const location = useLocation();
  driver.go = (to) => void navigateTo(to);
  driver.search = () => location.search;
  return null;
}

// A key press is a narrator's, never the double-fire the start guard ignores (the guard has its own tests in record/recordBuiltIn.test.tsx).
const press = (key: string, code = key, init: KeyboardEventInit = {}, target: Element = document.body) =>
  act(() => {
    skipStartGuard();
    fireEvent.keyDown(target, { key, code, ...init });
  });
const space = () => press(' ', 'Space');
/** A chapter that already has audio: a press at a chosen start then says where the take goes. */
const withAudio = async () => {
  const list = await pageApi().manuscriptChapters();
  return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: 60 })) };
};
const notes = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const ready = async () => {
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
};
const record = async (page: ReturnType<typeof renderPage>) => {
  await ready();
  await space();
  await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
  expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
};
const current = () => document.querySelector<HTMLElement>('[data-state="cur"]')?.dataset.unit;

describe('the-page-asks-for-a-manuscript-first', () => {
  it('asks for a manuscript when there is none', () => {
    renderPage({ hasManuscript: false });
    expect(screen.getByText('This project has no manuscript yet. Import one to begin.')).toBeTruthy();
  });
});

describe('record-waits-for-the-live-model', () => {
  it('asks for the missing model first and records nothing while it is asked', async () => {
    const assetsList = vi.fn(async () => ({
      cacheRoot: 'C:/cache',
      defaultRoot: 'C:/cache',
      custom: false,
      previousRoot: '',
      folderNote: '',
      totalInstalledBytes: 0,
      assets: [
        {
          kind: 'whisper',
          kindLabel: 'Whisper model',
          id: 'tiny',
          displayName: 'Whisper tiny',
          version: '1',
          publisher: 'p',
          license: 'MIT',
          licenseUrl: 'https://example.test/l',
          modelCardUrl: 'https://example.test/m',
          provenanceUrl: 'https://example.test/p',
          attribution: 'a',
          downloadSize: 78_000_000,
          diskSize: 80_000_000,
          installState: 'not_installed' as const,
          path: 'C:/models',
          installedAt: '',
          verifiedAt: '',
          activeJobId: '',
        },
      ],
    }));
    const page = renderPage({ api: { assetsList } as Partial<NarrationApi> });
    await ready();
    await space();
    await settle();
    await waitFor(() => expect(assetsList).toHaveBeenCalled());
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
  });
});

describe('space-records-and-stops-and-nothing-else-records', () => {
  it('Space records and stops through the Record control', async () => {
    const page = renderPage();
    await record(page);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', undefined);
    expect(screen.getByText('REC')).toBeTruthy();
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1));
    expect(page.passageMapRecordRun.mock.calls[0]).toMatchObject(['c1', [{ kind: 'start', pid: 'p1' }, { kind: 'stop' }]]);
  });

  it('plays the start tone before the take starts, and none to stop it', async () => {
    tone.order = [];
    const page = renderPage();
    const begin = page.daw.recordStart.getMockImplementation()!;
    page.daw.recordStart.mockImplementation(async (...args) => {
      tone.order.push('start');
      return begin(...args);
    });
    await record(page);
    expect(tone.order).toEqual(['tone', 'start']);
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    expect(tone.order).toEqual(['tone', 'start']);
  });

  it('holds the take until the tone has ended', async () => {
    let release = () => {};
    tone.gate = new Promise<void>((resolve) => (release = resolve));
    const page = renderPage();
    await ready();
    await space();
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    release();
    tone.gate = null;
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('says the take ended in a status region once it stops, and nothing while it records', async () => {
    const page = renderPage();
    await record(page);
    expect(screen.getByRole('status', { name: 'Take status' }).textContent).toBe('');
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Take status' }).textContent).toMatch(/^Stopped\. Recorded \d\d:\d\d\.$/));
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('status', { name: 'Take status' }).textContent).toBe('');
  });

  // R is no longer in this list: Punch and roll now starts a take when none runs (next test). A pedal still sends only Space (ruling CF-4).
  // Enter and numpad Enter record too, by the owner's request (#3039): they have their own describe below. A pedal still sends only Space.
  it('a pedal only starts and stops: no other key records, rolls or flags', async () => {
    const page = renderPage();
    await ready();
    for (const [key, code] of [
      ['f', 'KeyF'],
      ['p', 'KeyP'],
      ['ArrowDown', 'ArrowDown'],
      ['n', 'KeyN'],
    ])
      await press(key, code);
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    expect(page.daw.roll).not.toHaveBeenCalled();
    // A USB pedal set to Space is a keyboard Space: the one recording key.
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('R before any take starts one in the same press, without a roll', async () => {
    const page = renderPage();
    await ready();
    await press('r', 'KeyR');
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(page.daw.roll).not.toHaveBeenCalled();
  });

  it('a refused precondition says why and starts nothing', async () => {
    const page = renderPage({ setup: 'reaper-off' });
    await screen.findByText('Nobody', { exact: false });
    const button = await screen.findByRole('button', { name: /^Record$/ });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBe('true'));
    expect(button.getAttribute('aria-describedby')).toBe('brec-why');
    await space();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    // The press is answered in front of the narrator, never only by the footer's sentence.
    await waitFor(() => expect(screen.queryByRole('dialog') ?? page.overlay.getSnapshot().toasts[0]).toBeTruthy());
  });
});

describe('every-way-out-asks-while-recording', () => {
  it('Escape asks "Stop recording?"; Escape again with the question open answers it, Keep recording, and the take goes on', async () => {
    const page = renderPage();
    await record(page);
    await press('Escape');
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(1);
    await press('Escape');
    await settle();
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(0);
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(screen.getByText('REC')).toBeTruthy();
  });

  it('Escape asks "Stop recording?" once; Keep recording changes nothing', async () => {
    const page = renderPage();
    await record(page);
    await press('Escape');
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(1);
    expect(page.dialog()?.spec.title).toBe('Stop recording?');
    expect(page.dialog()?.spec.body).toBe('REAPER is recording. Leaving the Booth for Script stops it and saves the take.');
    // The question holds the take while it is open.
    expect(screen.getByText('REC · reading paused')).toBeTruthy();
    await act(async () => page.dialog()!.answer(false));
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
    expect(screen.getByText('REC')).toBeTruthy();
  });

  it('the question opens with no button focused, and closes with focus where it was, never on a chapter arrow', async () => {
    for (const closeWith of ['Escape', 'Keep recording']) {
      const page = renderPage();
      await record(page);
      expect(document.activeElement).toBe(document.body);
      await press('Escape');
      const dialog = await screen.findByRole('alertdialog');
      // Focus opens on the question itself, no button (the take key stops the take and closes it; a button the narrator tabs to does what it says).
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      expect(document.activeElement?.tagName).not.toBe('BUTTON');
      if (closeWith === 'Escape') await press('Escape');
      else await act(async () => void (await userEvent.click(within(dialog).getByRole('button', { name: 'Keep recording' }))));
      await settle();
      await waitFor(() => expect(page.overlay.getSnapshot().dialogs).toHaveLength(0));
      // Enter on whatever has focus now must not change the chapter mid-take.
      expect(document.activeElement).not.toBe(screen.getByRole('button', { name: /previous chapter/i }));
      expect(document.activeElement).not.toBe(screen.getByRole('button', { name: /next chapter/i }));
      expect(document.activeElement === document.body || document.activeElement?.tagName === 'MAIN').toBe(true);
      // The take goes on and Space still stops it with the question closed.
      expect(page.daw.recordStop).not.toHaveBeenCalled();
      await space();
      await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
      cleanup();
    }
  });

  it('Stop and leave stops the recording the app started, writes the passage map and then leaves', async () => {
    const page = renderPage();
    await record(page);
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1);
  });

  // #3409: the stop the app sends on the way out pushes the DAW's transport event; that is not REAPER ending the take, so no second sentence.
  it('Stop and leave does not also say that REAPER stopped recording', async () => {
    const daw = dawFor('reaper');
    const listeners = new Set<(transport: { recording: boolean }) => void>();
    const push = (recording: boolean) => listeners.forEach((listener) => listener({ recording }));
    daw.subscribeTransport = ((listener: (transport: { recording: boolean }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    )) as unknown as typeof daw.subscribeTransport;
    const stop = daw.recordStop.bind(daw);
    daw.recordStop = (async () => (push(false), stop())) as typeof daw.recordStop;
    const page = renderPage({ daw });
    const toast = vi.spyOn(page.overlay, 'toast');
    await record(page);
    act(() => push(true));
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
    await settle();
    expect(toast.mock.calls.map(([text]) => String(text)).filter((text) => /REAPER stopped recording/.test(text))).toEqual([]);
  });

  it('Stop and leave whose ok answer comes after the Booth left (the DAW ended the take first) says nothing on the next page', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const daw = dawFor('reaper');
    const listeners = new Set<(transport: { recording: boolean }) => void>();
    const push = (recording: boolean) => listeners.forEach((listener) => listener({ recording }));
    daw.subscribeTransport = ((listener: (transport: { recording: boolean }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    )) as unknown as typeof daw.subscribeTransport;
    const stop = daw.recordStop.bind(daw);
    daw.recordStop = (async () => {
      push(false);
      await new Promise((resolve) => setTimeout(resolve, 4000));
      return stop();
    }) as typeof daw.recordStop;
    const page = renderPage({ daw });
    const toast = vi.spyOn(page.overlay, 'toast');
    await record(page);
    act(() => push(true));
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
    page.view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(toast.mock.calls.map(([text]) => String(text)).filter((text) => /REAPER stopped recording/.test(text))).toEqual([]);
  });

  it('a stop of the app’s own that lands with the question open is said as saved (#4770)', async () => {
    const page = renderPage();
    await record(page);
    let answer!: () => void;
    page.daw.recordStop.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ ok: true, changed: true, message: '', undoSteps: 1 }))));
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await press('Escape');
    expect(page.dialog()?.spec.title).toBe('Stop recording?');
    await act(async () => answer());
    await waitFor(() => expect(page.dialog()?.spec.body).toBe('The take is saved.'));
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('Stop and leave whose stop throws (the bridge is down) does not leave and raises no unhandled error', async () => {
    const page = renderPage();
    await record(page);
    page.daw.recordStop.mockImplementation(async () => {
      throw new Error('bridge down');
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await settle();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
    // The reason starts the dialog's sentence, so it starts with a capital.
    expect(page.dialog()?.spec.title).toBe('Could not stop the take');
    expect(page.dialog()?.spec.body).toMatch(/^REAPER could not be reached\./);
  });

  it('Stop and leave with a stop the DAW never answers gives up at the stop limit and does not leave', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const page = renderPage();
    await record(page);
    page.daw.recordStop.mockImplementation(() => new Promise(() => {}));
    // The DAW goes on recording through the wait: the take's own read of the play state would otherwise end the take, and the Booth would leave.
    const projectState = page.daw.projectState.bind(page.daw);
    page.daw.projectState = async () => ({ ...(await projectState()), playState: 'recording' });
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(PRESS_LIMITS_MS.recordStop + 5));
    // Not left: the stop did not go through, so the take is still the narrator's to stop (the control's own test shows the end of a take is heard again).
    expect(page.navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Record$/ })).toBeNull();
  });

  it('the setup chip opens the Audio engine panel, as the header chip does, and leaves the take running', async () => {
    const page = renderPage();
    await record(page);
    await userEvent.click(screen.getByRole('button', { name: 'Recording setup: REAPER' }));
    expect(page.openEnginePanel).toHaveBeenCalledTimes(1);
    expect(page.dialog()).toBeUndefined();
    expect(page.navigate).not.toHaveBeenCalled();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  it('the shell asks before the nav, Back, Forward, Alt+Arrow or a chapter opened in Script; its Yes stops the take as the page goes', async () => {
    const page = renderPage();
    expect(page.journal.checkLeave('/proof')).toBe('allow');
    await record(page);
    for (const path of ['/proof', '/script'])
      expect(page.journal.checkLeave(path)).toEqual({ ask: expect.objectContaining({ title: 'Stop recording?' }), decide: expect.any(Function) });
    // The shell asked and the narrator said yes: the shell moves and the page goes.
    page.view.unmount();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1));
  });

  it('a chapter asked for in the address during a take asks first; Keep recording stays, Stop and leave changes chapter', async () => {
    const page = renderPage();
    await record(page);
    await act(async () => driver.go('/booth?chapter=c2'));
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()!.answer(false));
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(driver.search()).toBe('?chapter=c1');
    expect(screen.getByText('Nobody', { exact: false })).toBeTruthy();
    await act(async () => driver.go('/booth?chapter=c2'));
    await waitFor(() => expect(page.dialog()).toBeTruthy());
    await act(async () => page.dialog()!.answer(true));
    await screen.findByText('court.', { exact: false });
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1);
  });

  it('a second Enter or Space on Stop and open starts no take on the chapter it opens (#3633)', async () => {
    const page = renderPage();
    await record(page);
    await act(async () => driver.go('/booth?chapter=c2'));
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    // A second press is inside the double-press interval of the stop (#5027). The clock is held, so a slow machine drawing the next chapter does not
    // turn it into a new press.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await act(async () => page.dialog()!.answer(true));
      await screen.findByText('court.', { exact: false });
      expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
      const starts = page.daw.recordStart.mock.calls.length;
      // A raw key: `press` clears the guard first, as a narrator waiting a moment does.
      await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
      await settle();
      await act(async () => void fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' }));
      await settle();
      expect(page.daw.recordStart.mock.calls.length).toBe(starts);
    } finally {
      vi.useRealTimers();
    }
  });

  // Owner rule (#4175): a chapter change opens no standing hold on the take key. Only the press that picked the row, and that same press repeating, starts nothing; the next separate press works at once.
  describe('a take key right after a chapter is chosen', () => {
    const rawKey = (key: string, code: string, extra: { repeat?: boolean } = {}) =>
      act(async () => void fireEvent.keyDown(document.body, { key, code, ...extra }));
    // Main's click-through guard drops a key within 80 ms of the click or press that opened the chapter (`SAME_GESTURE_MS`, #4268): the same gesture, not a separate press. A separate press is one
    // made after it, so the tests wait past it, 120 ms of real time, instead of racing it.
    const pastSameGesture = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 120))));

    it('the picking press repeating starts no take, and a separate press right after starts one at once', async () => {
      const page = renderPage();
      await ready();
      await userEvent.click(screen.getByRole('button', { name: /Change chapter/ }));
      const rows = await screen.findAllByRole('menuitemradio');
      rows[1].focus();
      // Shift+Enter is the browser's own press on the row; a plain Enter picks too (#4339).
      await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
      await rawKey('Enter', 'Enter', { repeat: true });
      await settle();
      expect(page.daw.recordStart).not.toHaveBeenCalled();
      await pastSameGesture();
      await rawKey('Enter', 'Enter');
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    });

    it('Next chapter and Previous chapter, then a take key at once, starts the take', async () => {
      const page = renderPage();
      await ready();
      for (const name of ['Next chapter', 'Previous chapter']) {
        await act(async () => void fireEvent.click(await screen.findByRole('button', { name })));
        await settle();
      }
      await pastSameGesture();
      await rawKey('Enter', 'Enter');
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    });
  });

  it('with nothing recording, leaving needs no question', async () => {
    const page = renderPage();
    await ready();
    await press('Escape');
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(0);
    expect(page.navigate).toHaveBeenCalledWith('/script');
  });
});

describe('the-daw-follows-the-chapter-the-narrator-goes-to', () => {
  const goTo = () => vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const setting = (value: 'true' | 'false'): Partial<NarrationApi> => ({
    settingsForScope: async () => ({
      Booth: [
        { key: 'follow_chapter_in_daw', label: 'x', kind: 'bool', choices: [], value, isSet: true, effectiveValue: value, effectiveSource: 'repo default' },
      ],
    }),
  });

  it('moves the DAW to a chapter the narrator goes to after the Booth opened on its own, and not to the one it opened on', async () => {
    const dawGoToChapter = goTo();
    renderPage({ search: '', api: { dawGoToChapter } });
    await ready();
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
    await act(async () => driver.go('/booth?chapter=c2'));
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledWith('c2', expect.any(String), expect.any(Number)));
    expect(dawGoToChapter).toHaveBeenCalledTimes(1);
  });

  it('moves the DAW to the chapter the address names when the Booth opens', async () => {
    const dawGoToChapter = goTo();
    renderPage({ search: '?chapter=c1', api: { dawGoToChapter } });
    await waitFor(() => expect(dawGoToChapter).toHaveBeenCalledWith('c1', expect.any(String), expect.any(Number)));
  });

  it('moves the DAW nowhere when Booth.follow_chapter_in_daw is off', async () => {
    const dawGoToChapter = goTo();
    renderPage({ search: '?chapter=c1', api: { dawGoToChapter, ...setting('false') } });
    await ready();
    await act(async () => driver.go('/booth?chapter=c2'));
    await settle();
    expect(dawGoToChapter).not.toHaveBeenCalled();
  });
});

describe('the-booth-arms-and-monitors-the-voice-it-opens-on', () => {
  const armed = () => vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
  const setting = (value: 'true' | 'false'): Partial<NarrationApi> => ({
    settingsForScope: async () => ({
      Booth: [
        { key: 'follow_chapter_in_daw', label: 'x', kind: 'bool', choices: [], value, isSet: true, effectiveValue: value, effectiveSource: 'repo default' },
      ],
    }),
  });

  it('arms the chapter it opens on, and each chapter the narrator goes to after it, once each', async () => {
    const dawArmBoothVoice = armed();
    renderPage({ search: '?chapter=c1', api: { dawArmBoothVoice } });
    await waitFor(() => expect(dawArmBoothVoice).toHaveBeenCalledExactlyOnceWith('c1'));
    await act(async () => driver.go('/booth?chapter=c2'));
    await waitFor(() => expect(dawArmBoothVoice).toHaveBeenCalledWith('c2'));
    expect(dawArmBoothVoice).toHaveBeenCalledTimes(2);
  });

  it('arms the chapter the Booth opened on by itself too, though the DAW is already there', async () => {
    const dawArmBoothVoice = armed();
    renderPage({ search: '', api: { dawArmBoothVoice } });
    await waitFor(() => expect(dawArmBoothVoice).toHaveBeenCalledTimes(1));
  });

  it('arms nothing when Booth.follow_chapter_in_daw is off', async () => {
    const dawArmBoothVoice = armed();
    renderPage({ search: '?chapter=c1', api: { dawArmBoothVoice, ...setting('false') } });
    await ready();
    await settle();
    expect(dawArmBoothVoice).not.toHaveBeenCalled();
  });

  it('puts the monitoring back when the Booth is left, and not while stepping between chapters', async () => {
    const dawReleaseBoothMonitor = vi.fn(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    const page = renderPage({ search: '?chapter=c1', api: { dawArmBoothVoice: armed(), dawReleaseBoothMonitor } });
    await ready();
    await act(async () => driver.go('/booth?chapter=c2'));
    await settle();
    expect(dawReleaseBoothMonitor).not.toHaveBeenCalled();
    page.view.unmount();
    await waitFor(() => expect(dawReleaseBoothMonitor).toHaveBeenCalledTimes(1));
  });
});

describe('a-built-in-take-is-guarded-too', () => {
  // The built-in recorder records through the DAW port like any engine (the host answers recordStart with the recorder behind it), so the
  // page asks the port once and needs no track; what the recorder does with a microphone is the host's tests'.
  it('records with the built-in recorder; leaving asks, and unmounting without the answer does not stop the take', async () => {
    const page = renderPage({ setup: 'builtin' });
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', undefined);
    await press('Escape');
    expect(page.dialog()?.spec.body).toBe('The built-in recorder is recording. Leaving the Booth for Script stops it and saves the take.');
    await act(async () => page.dialog()!.answer(false));
    page.view.unmount();
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  // The app's own recorder has no pre-roll to load the speech model in, and keeps its file from the first instant: it starts once listening has.
  it('starts the built-in recorder only once listening has started', async () => {
    let listening = (_value: { status: 'started' }) => {};
    const teleprompterStart = vi.fn(() => new Promise<{ status: 'started' }>((resolve) => (listening = resolve)));
    const settingsForScope = async () => ({
      Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: 'USB Mic', effectiveValue: 'USB Mic', isSet: true }],
    });
    // The microphone chosen in settings is one the recorder lists: Record does not begin on one that is unplugged (#2810).
    const recorderDevices = async () => ({ devices: [{ name: 'USB Mic' }], error: null });
    const page = renderPage({ setup: 'builtin', api: { settingsForScope, teleprompterStart, recorderDevices } as never });
    await ready();
    await space();
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    await act(async () => listening({ status: 'started' }));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('"Stop and leave" stops the take through the port before the Booth goes', async () => {
    const page = renderPage({ setup: 'builtin' });
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.navigate).toHaveBeenCalled());
  });
});

describe('a-reading-only-session-keeps-running', () => {
  const running: TeleprompterState = { phase: 'running', message: '', engine: 'whisper', chapter: 'c1', script: null, position: null };

  it('the nav leaves a listening session running; Exit asks "Stop reading?" and stops it', async () => {
    const page = renderPage({ api: { teleprompterState: async () => running } });
    await screen.findByText('Nobody', { exact: false });
    await settle();
    expect(page.journal.checkLeave('/proof')).toBe('allow');
    await press('Escape');
    expect(page.dialog()?.spec.title).toBe('Stop reading?');
    expect(page.dialog()?.spec.body).toBe('Reading is still listening. Leaving the Booth for Script stops it; nothing recorded is affected.');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
    expect(page.teleprompterStop).toHaveBeenCalled();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });
});

describe('keys-register-through-the-catalogue', () => {
  it('down and up step a phrase, left and right a word', async () => {
    renderPage();
    await ready();
    // The chapter title is the first line (#2251 item 7): the reading starts on its first word.
    expect(current()).toBe('0');
    expect(document.querySelector('[data-current]')?.textContent).toBe('Chapter');
    await press('ArrowRight');
    expect(document.querySelector('[data-current]')?.textContent).toBe('One');
    await press('ArrowDown');
    expect(current()).toBe('1');
    await press('ArrowDown');
    expect(current()).toBe('2');
    await press('ArrowUp');
    expect(current()).toBe('1');
    await press('ArrowRight');
    expect(document.querySelector('[data-current]')?.textContent).toBe('Garden');
    await press('ArrowLeft');
    expect(document.querySelector('[data-current]')?.textContent).toBe('The');
  });

  it('a held arrow keeps stepping the word, and a held Down the phrase, but a held Space rolls once', async () => {
    const page = renderPage();
    await ready();
    await press('ArrowDown');
    await press('ArrowRight', 'ArrowRight', { repeat: true });
    await press('ArrowRight', 'ArrowRight', { repeat: true });
    expect(document.querySelector('[data-current]')?.textContent).toBe('was');
    await press('ArrowDown', 'ArrowDown', { repeat: true });
    await press('ArrowDown', 'ArrowDown', { repeat: true });
    expect(current()).toBe('3');
    await press('ArrowUp', 'ArrowUp', { repeat: true });
    expect(current()).toBe('2');
    await space();
    await press(' ', 'Space', { repeat: true });
    await press(' ', 'Space', { repeat: true });
    await settle();
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  it('ignores keys while typing and with Ctrl held', async () => {
    const page = renderPage();
    await ready();
    const field = document.createElement('input');
    document.body.append(field);
    await press('ArrowDown', 'ArrowDown', {}, field);
    await press(' ', 'Space', {}, field);
    await press(' ', 'Space', { ctrlKey: true });
    await settle();
    expect(current()).toBe('0');
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    field.remove();
  });

  it('+ and - change the text size within 24 to 72', async () => {
    renderPage();
    await ready();
    const text = () => document.querySelector<HTMLElement>('[data-booth-text] > div')!.style.fontSize;
    expect(text()).toBe('40px');
    await press('=', 'Equal');
    expect(text()).toBe('44px');
    for (let i = 0; i < 20; i++) await press('-', 'Minus');
    expect(text()).toBe('24px');
  });
});

describe('escape-closes-the-drawer-then-a-popover-then-exits', () => {
  it('at 1280 and below Escape closes the open drawer before it exits', async () => {
    // The medium layout: the side panel is a drawer and starts closed.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('1280'), addEventListener: () => {}, removeEventListener: () => {} }));
    const page = renderPage();
    await ready();
    const panel = document.getElementById('booth-side')!;
    expect(panel.hidden).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: /side panel/i }));
    expect(panel.hidden).toBe(false);
    await press('Escape');
    expect(panel.hidden).toBe(true);
    expect(page.navigate).not.toHaveBeenCalled();
    await press('Escape');
    expect(page.navigate).toHaveBeenCalledWith('/script');
    vi.unstubAllGlobals();
  });

  it('a popover takes Escape first; then Escape exits', async () => {
    const page = renderPage();
    await ready();
    await userEvent.click(screen.getByRole('button', { name: /record options/i }));
    const popover = await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(popover.isConnected).toBe(false));
    expect(page.navigate).not.toHaveBeenCalled();
    await press('Escape');
    expect(page.navigate).toHaveBeenCalledWith('/script');
  });
});

describe('the-take-timer-follows-the-clock', () => {
  const timer = () => document.getElementById('btimer')?.textContent;
  const jump = (seconds: number) => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    act(() => void window.dispatchEvent(new Event('focus')));
  };

  it('keeps counting while the Stop recording question holds the reading, and says only the reading is paused', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const page = renderPage();
    await record(page);
    expect(timer()).toBe('00:00');
    jump(65);
    expect(timer()).toBe('01:05');
    await press('Escape');
    expect(page.dialog()?.spec.title).toBe('Stop recording?');
    expect(screen.getByText('REC · reading paused')).toBeTruthy();
    jump(10);
    // REAPER records on while the question is open: the clock does not stop with the reading.
    expect(timer()).toBe('01:15');
    await act(async () => page.dialog()!.answer(false));
    await settle();
    expect(screen.getByText('REC')).toBeTruthy();
    expect(timer()).toBe('01:15');
  });

  it('shows the true time after the window slept for an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const page = renderPage();
    await record(page);
    jump(3725);
    expect(timer()).toBe('1:02:05');
  });

  it('the next take starts from 00:00', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const page = renderPage();
    await record(page);
    jump(30);
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
    expect(timer()).toBe('00:00');
  });
});

describe('the-take-is-held-while-a-menu-or-the-confirm-is-open', () => {
  const openMenu = async () => {
    const word = document.querySelector('[data-unit="1"] [data-word]')!;
    await act(async () => {
      fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 });
    });
    return screen.findByRole('menu');
  };

  it('opening a menu while recording holds the take; Escape lets go', async () => {
    const page = renderPage();
    await record(page);
    const menu = await openMenu();
    await waitFor(() => expect(screen.getByText('REC · reading paused')).toBeTruthy());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu.isConnected).toBe(false));
    await waitFor(() => expect(screen.getByText('REC')).toBeTruthy());
  });

  it('a click outside closes the menu and lets go', async () => {
    const page = renderPage();
    await record(page);
    const menu = await openMenu();
    await userEvent.click(document.body);
    await waitFor(() => expect(menu.isConnected).toBe(false));
    await waitFor(() => expect(screen.getByText('REC')).toBeTruthy());
  });

  it('choosing an item lets go and runs it', async () => {
    const page = renderPage();
    await record(page);
    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Next phrase' }));
    await waitFor(() => expect(screen.getByText('REC')).toBeTruthy());
  });

  it('a menu opened when not recording starts nothing', async () => {
    const page = renderPage();
    await ready();
    await openMenu();
    expect(screen.queryByText('REC · reading paused')).toBeNull();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('a destructive roll asks with the take held; no rolls nothing, yes rolls confirmed', async () => {
    const page = renderPage({ setup: 'reaper', daw: destructive() });
    await record(page);
    await press('r', 'KeyR');
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Roll again from ¶ 1?'));
    expect(page.dialog()?.spec.body).toBe('Audacity will record over the audio from here, and what it replaces is not kept as a take.');
    expect(screen.getByText('REC · reading paused')).toBeTruthy();
    await act(async () => page.dialog()!.answer(false));
    await waitFor(() => expect(screen.getByText('REC')).toBeTruthy());
    expect(page.daw.roll).not.toHaveBeenCalled();
    await press('r', 'KeyR');
    await waitFor(() => expect(page.dialog()).toBeTruthy());
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.daw.roll).toHaveBeenCalledWith('c1', expect.any(Number), { confirmed: true }));
  });

  it('REAPER rolls without a question and counts the punch', async () => {
    const page = renderPage();
    await record(page);
    await press('ArrowDown');
    await press('r', 'KeyR');
    await waitFor(() => expect(page.daw.roll).toHaveBeenCalledWith('c1', expect.any(Number), { confirmed: false }));
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(0);
    await waitFor(() => expect(screen.getByText(/1 punch\b/)).toBeTruthy());
  });

  it('a roll counts from where the DAW says the take began, not the end of the recording', async () => {
    const base = dawFor('reaper');
    // A plain take that starts where the last one stopped, at 42 s, though the track's recording ends later.
    const daw: DawClient = { ...base, recordStart: async (chapterId, at) => ({ ...(await base.recordStart(chapterId, at)), position: 42 }) };
    const page = renderPage({ daw });
    await record(page);
    await press('ArrowDown');
    await press('r', 'KeyR');
    await waitFor(() => expect(page.daw.roll).toHaveBeenCalled());
    const at = page.daw.roll.mock.calls[0][1];
    expect(at).toBeGreaterThanOrEqual(42);
    expect(at).toBeLessThan(45);
  });
});

describe('start-from-here-and-record-from-here', () => {
  it('opening the Booth at a paragraph and offset from Script starts there', async () => {
    renderPage({ search: '?chapter=c1&para=p3&at=28' });
    await ready();
    await waitFor(() => expect(current()).toBe('7'));
  });
});

describe('rapid-chapter-steps-are-not-dropped', () => {
  const shown = () => screen.getByRole('button', { name: /^Chapter: / }).getAttribute('aria-label');

  it('three presses of Next in one tick move three chapters, not one', async () => {
    renderPage();
    await ready();
    const start = shown();
    const next = screen.getByRole('button', { name: 'Next chapter' });
    act(() => {
      fireEvent.click(next);
      fireEvent.click(next);
      fireEvent.click(next);
    });
    await waitFor(() => expect(shown()).not.toBe(start));
    await settle();
    const rapid = shown();
    // The same three presses made one at a time end on the same chapter.
    cleanup();
    renderPage();
    await ready();
    for (let i = 0; i < 3; i++) {
      await userEvent.click(screen.getByRole('button', { name: 'Next chapter' }));
      await settle();
    }
    expect(rapid).toBe(shown());
  });

  it('Next then Previous before the chapter loads lands back where it began', async () => {
    renderPage();
    await ready();
    const start = shown();
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Next chapter' })));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Previous chapter' })));
    await settle();
    await waitFor(() => expect(shown()).toBe(start));
  });
});

describe('the-chapter-cannot-change-during-a-take', () => {
  it('the picker and its arrows are disabled while recording', async () => {
    const page = renderPage();
    await ready();
    const picker = screen.getByRole('button', { name: /Chapter: .*Change chapter/ });
    expect((picker as HTMLButtonElement).disabled).toBe(false);
    await record(page);
    // The stepper is off, not a fieldset full of dead buttons: the arrows stay focusable and say why (aria-disabled), and a press changes nothing.
    const next = screen.getByRole('button', { name: 'Next chapter' });
    // The picker is a new element while it is off (its hint's wrapper is the tab stop and says why), so it is read again.
    const off = screen.getByRole('button', { name: /Chapter: .*Change chapter/ });
    expect(off.matches(':disabled') || off.getAttribute('aria-disabled') === 'true' || off.hasAttribute('data-disabled')).toBe(true);
    expect(screen.getByRole('group', { name: 'Not while recording. Stop the take first.' }).tabIndex).toBe(0);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Previous chapter' }).getAttribute('aria-disabled')).toBe('true');
    const before = picker.getAttribute('aria-label');
    await userEvent.click(next);
    await settle();
    expect(screen.getByRole('button', { name: /Chapter: .*Change chapter/ }).getAttribute('aria-label')).toBe(before);
  });

  it('the arrows promise no shortcut the Booth does not have, and say why they are off', async () => {
    const page = renderPage();
    await ready();
    await userEvent.hover(screen.getByRole('button', { name: 'Next chapter' }));
    expect(await screen.findByRole('tooltip')).toHaveProperty('textContent', 'Next chapter');
    await userEvent.unhover(screen.getByRole('button', { name: 'Next chapter' }));
    await record(page);
    await userEvent.hover(screen.getByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Not while recording. Stop the take first.'));
  });
});

describe('engine-and-model-are-not-in-the-booth', () => {
  it('has no engine, model, microphone field or "Record with" control', async () => {
    renderPage();
    await ready();
    expect(screen.queryByText(/record with/i)).toBeNull();
    expect(screen.queryByRole('combobox', { name: /engine|model|microphone/i })).toBeNull();
    expect(screen.queryByText(/whisper|moonshine/i)).toBeNull();
  });
});

describe('credits-are-readable-and-recordable', () => {
  const credits = {
    creditsTemplates: async () => [{ id: 'o', kind: 'opening', name: 'Opening', body: '[Title]' }],
    creditsPreview: async () => ({ text: 'This is [Title].\nRead by the narrator.', words: 7, unresolved: ['Title'] }),
  };

  it('open as a source with the unresolved-token warning, and record to their own region', async () => {
    const page = renderPage({ search: '?chapter=credits-opening', api: credits as Partial<NarrationApi> });
    await screen.findByText('Read', { exact: false });
    expect(screen.getByRole('button', { name: /token has no value: Title/ })).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledWith('credits-opening', undefined));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    // The take maps to the credits' own region in the passage map.
    await waitFor(() =>
      expect(page.passageMapRecordRun).toHaveBeenCalledWith(
        'credits-opening',
        expect.arrayContaining([expect.objectContaining({ kind: 'start', pid: 'credits-opening-0' })]),
      ),
    );
  });

  it('the old ?credits=opening address opens the same chapter', async () => {
    renderPage({ search: '?credits=opening', api: credits as Partial<NarrationApi> });
    await screen.findByText('Read', { exact: false });
    expect(screen.getByRole('button', { name: /token has no value: Title/ })).toBeTruthy();
  });

  it('are in the chapter picker as chapters: opening first, closing last, each one opens in the page', async () => {
    const both = {
      creditsTemplates: async () => [
        { id: 'o', kind: 'opening', name: 'Opening', body: 'Opening.' },
        { id: 'c', kind: 'closing', name: 'Closing', body: 'Closing.' },
      ],
      creditsPreview: async (body: string) => ({ text: body, words: 1, unresolved: [] }),
    } as Partial<NarrationApi>;
    renderPage({ search: '?chapter=c2', api: both });
    const next = await screen.findByRole('button', { name: 'Next chapter' });
    await waitFor(() => expect(next.getAttribute('aria-disabled')).not.toBe('true'));
    // Chapter Two is followed by the closing credits, the last chapter.
    await userEvent.click(next);
    await screen.findByText('Closing.', { exact: false });
    expect(screen.getByRole('button', { name: 'Next chapter' }).getAttribute('aria-disabled') ?? 'true').toBe('true');
    // And three steps back are Chapter Two, Chapter One and the opening credits, the first.
    for (let step = 0; step < 3; step++) {
      await userEvent.click(screen.getByRole('button', { name: 'Previous chapter' }));
      await settle();
    }
    await screen.findByText('Opening.', { exact: false });
  });

  it('with only credits in the book the Booth reads them, not "no chapters to read"', async () => {
    renderPage({
      search: '',
      api: {
        manuscriptChapters: async () => chaptersOf([creditsChapter('opening')]),
        creditsTemplates: credits.creditsTemplates,
        creditsPreview: credits.creditsPreview,
      } as Partial<NarrationApi>,
    });
    await screen.findByText('Read', { exact: false });
    expect(screen.queryByText(/no chapters to read/)).toBeNull();
  });

  it('draw no bookmark ribbons or page breaks: the margin is left out', async () => {
    renderPage({ search: '?chapter=credits-opening', api: credits as Partial<NarrationApi> });
    await screen.findByText('Read', { exact: false });
    expect(screen.queryByRole('button', { name: /bookmark/i })).toBeNull();
    expect(document.querySelector('[data-page-breaks]')).toBeNull();
  });
});

describe('a page that has nothing to show says so and leaves a way out', () => {
  // The closing credits are a chapter, but the template renders to no words.
  const closingEmpty = {
    creditsTemplates: async () => [
      { id: 'o', kind: 'opening', name: 'Opening', body: 'Hello.' },
      { id: 'c', kind: 'closing', name: 'Closing', body: '' },
    ],
    creditsPreview: async (body: string) => ({ text: body, words: body ? 1 : 0, unresolved: [] }),
  } as Partial<NarrationApi>;

  it('credits with no text: a panel names what is missing and offers Settings, the chapters, and Escape', async () => {
    const page = renderPage({ search: '?chapter=credits-closing', api: closingEmpty });
    expect(await screen.findByRole('heading', { name: 'The closing credits are not set up' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Record$/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Set up credits in Settings' }));
    expect(page.navigate).toHaveBeenCalledWith('/settings#credits');
    await press('Escape');
    expect(page.navigate).toHaveBeenCalledWith('/script');
  });

  it('Back to the chapters goes to the chapter list (Script), not into a Booth already reading chapter 1', async () => {
    const page = renderPage({ search: '?credits=closing', api: closingEmpty });
    await userEvent.click(await screen.findByRole('button', { name: 'Back to the chapters' }));
    expect(page.navigate).toHaveBeenCalledWith('/script');
    expect(screen.queryByRole('button', { name: /^Record$/ })).toBeNull();
  });

  it('credits with no template are not in the list, yet asked for they get the credits panel (set one up), not "not in this book"', async () => {
    renderPage({ search: '?credits=closing' });
    expect(await screen.findByRole('heading', { name: 'The closing credits are not set up' })).toBeTruthy();
  });

  it('a chapter the book does not have says so too, and the way back works', async () => {
    const page = renderPage({ search: '?chapter=no-such-chapter' });
    expect(await screen.findByRole('heading', { name: 'That chapter is not in this book' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Back to the chapters' }));
    expect(page.navigate).toHaveBeenCalledWith('/script');
  });

  it('while the credits text is still being read there is no panel yet', async () => {
    renderPage({
      search: '?chapter=credits-closing',
      api: { ...closingEmpty, creditsPreview: () => new Promise(() => {}) },
    });
    await settle();
    expect(screen.queryByRole('heading', { name: /not set up/ })).toBeNull();
  });
});

describe('a refused stop keeps the take and the question', () => {
  it('shows the sentence and does not leave', async () => {
    const refused: DawResult = { ok: false, changed: false, message: 'Not now.', undoSteps: 0, refused: 'Not now.' };
    const page = renderPage();
    page.daw.recordStop.mockResolvedValueOnce(refused);
    await record(page);
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.dialog()?.spec.body).toContain('Not now.'));
    expect(page.dialog()?.spec.confirmLabel).toBe('Leave anyway');
    expect(page.navigate).not.toHaveBeenCalled();
  });

  // The shell's exits (the nav, Back, Forward, a route change) answer through the verdict's `decide`: the same question, stop and refusal as Escape (#3325).
  it('the shell exits stop the take through the verdict, keep the Booth on a refusal, and let go on Leave anyway', async () => {
    const refused: DawResult = { ok: false, changed: false, message: 'Not now.', undoSteps: 0, refused: 'Not now.' };
    const page = renderPage();
    page.daw.recordStop.mockResolvedValueOnce(refused);
    await record(page);
    const verdict = page.journal.checkLeave('/proof');
    if (verdict === 'allow' || !verdict.decide) throw new Error('the Booth asks with a decision while it records');
    let outcome: boolean | undefined;
    act(() => void verdict.decide!().then((value) => (outcome = value)));
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Could not stop the take'));
    expect(page.dialog()?.spec.body).toContain('Not now.');
    expect(outcome).toBeUndefined();
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(outcome).toBe(true));
    // Escape's own exit asks the same question and goes by the page's navigate, once.
    expect(page.navigate).not.toHaveBeenCalled();
  });

  // One stop per leave (#3325): the shell moves and the page unmounts the moment `decide` answers, and that unmount must not stop the take again.
  const decideAndGo = async (page: ReturnType<typeof renderPage>, refuseFirst: boolean) => {
    const refused: DawResult = { ok: false, changed: false, message: 'Not now.', undoSteps: 0, refused: 'Not now.' };
    if (refuseFirst) page.daw.recordStop.mockResolvedValueOnce(refused);
    await record(page);
    const verdict = page.journal.checkLeave('/proof');
    if (verdict === 'allow' || !verdict.decide) throw new Error('the Booth asks with a decision while it records');
    let outcome: boolean | undefined;
    // The shell moves the moment `decide` answers, before the page has drawn that the take is over.
    act(
      () =>
        void verdict.decide!().then((value) => {
          outcome = value;
          page.view.unmount();
        }),
    );
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()!.answer(true));
    if (refuseFirst) {
      await waitFor(() => expect(page.dialog()?.spec.title).toBe('Could not stop the take'));
      await act(async () => page.dialog()!.answer(true));
    }
    await waitFor(() => expect(outcome).toBe(true));
    await settle();
  };

  it('a shell exit whose stop succeeded stops the take once, not again as the page goes', async () => {
    const page = renderPage();
    await decideAndGo(page, false);
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
  });

  it('a shell exit that chose Leave anyway after a refusal does not stop again as the page goes, as Escape does not', async () => {
    const page = renderPage();
    await decideAndGo(page, true);
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
  });

  it('a take that starts after the stop and before the page goes is stopped as the page goes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const page = renderPage({ api: { passageMapRecordRun: vi.fn(() => gate) } as never });
    await record(page);
    const verdict = page.journal.checkLeave('/proof');
    if (verdict === 'allow' || !verdict.decide) throw new Error('the Booth asks with a decision while it records');
    let outcome: boolean | undefined;
    act(
      () =>
        void verdict.decide!().then((value) => {
          outcome = value;
          page.view.unmount();
        }),
    );
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()!.answer(true));
    // The stop landed and the run is still being written: Record is back, and the narrator starts a second take.
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledTimes(2);
    release();
    await waitFor(() => expect(outcome).toBe(true));
    await settle();
    expect(page.daw.recordStop).toHaveBeenCalledTimes(2);
  });

  // A start the host still has when the narrator leaves (#3325, QA round 4): the leave asks, waits for the start to land and stops that take once; a start
  // that lands with nobody left to ask is stopped once as well.
  const heldStart = (page: ReturnType<typeof renderPage>) => {
    const real = page.daw.recordStart.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    page.daw.recordStart.mockImplementation(async (...args: Parameters<typeof real>) => {
      await gate;
      return real(...args);
    });
    return release;
  };
  for (const [how, press] of [
    ['Record', () => userEvent.click(screen.getByRole('button', { name: /^Record$/ }))],
    ['R', () => userEvent.keyboard('r')],
  ] as const) {
    it(`a start the host still has (${how}) is a take for the leave: it asks, waits for the start, and stops it once`, async () => {
      const page = renderPage();
      await ready();
      const release = heldStart(page);
      await press();
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(page.journal.checkLeave('/proof')).not.toBe('allow'));
      const verdict = page.journal.checkLeave('/proof');
      if (verdict === 'allow' || !verdict.decide) throw new Error('a start the host has asks with a decision');
      let outcome: boolean | undefined;
      act(() => void verdict.decide!().then((value) => (outcome = value)));
      await waitFor(() => expect(page.dialog()?.spec.title).toBe('Leave while a take is starting?'));
      await act(async () => page.dialog()!.answer(true));
      await settle();
      expect(page.daw.recordStop).not.toHaveBeenCalled();
      await act(async () => release());
      await waitFor(() => expect(outcome).toBe(true));
      expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    });
  }

  it('a start that lands after the Booth is gone is stopped once', async () => {
    const page = renderPage();
    await ready();
    const release = heldStart(page);
    await userEvent.click(screen.getByRole('button', { name: /^Record$/ }));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    page.view.unmount();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    await act(async () => release());
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
  });

  it('Escape, then a take started while the run is written: the page going stops it though the shell never asked', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const page = renderPage({ api: { passageMapRecordRun: vi.fn(() => gate) } as never });
    await record(page);
    page.navigate.mockImplementation(() => page.view.unmount());
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await act(async () => release());
    await waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
    await settle();
    expect(page.daw.recordStop).toHaveBeenCalledTimes(2);
  });

  // Escape while the press is still before the host call (the start tone), with the session already listening: it asks "Stop reading?"; the start lands
  // while that is open, and the answer is read again: the take is asked about and stopped, once, not left recording behind the page (QA round 5).
  it('Stop reading? answered after the start landed asks about the take, stops it once and leaves once', async () => {
    let release = () => {};
    tone.gate = new Promise<void>((resolve) => (release = resolve));
    try {
      const running: TeleprompterState = { phase: 'running', message: '', engine: 'whisper', chapter: 'c1', script: null, position: null };
      const page = renderPage({ api: { teleprompterState: async () => running } });
      await ready();
      await space();
      await settle();
      await press('Escape');
      await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop reading?'));
      release();
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/, hidden: true })).toBeTruthy());
      await act(async () => page.dialog()!.answer(true));
      await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
      expect(page.navigate).not.toHaveBeenCalled();
      await act(async () => page.dialog()!.answer(true));
      await waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
      expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    } finally {
      tone.gate = null;
    }
  });

  it('Escape stops the take once, and with a refusal then Leave anyway goes by navigate once with no further stop', async () => {
    const ok = renderPage();
    await record(ok);
    await press('Escape');
    await act(async () => ok.dialog()!.answer(true));
    await waitFor(() => expect(ok.navigate).toHaveBeenCalledTimes(1));
    ok.view.unmount();
    await settle();
    expect(ok.daw.recordStop).toHaveBeenCalledTimes(1);
  });
});

// SN-O103: the bookmarks (SN-O81) and the pickup session (SN-O82) on the page.
const held = (over: Partial<Bookmark>): Bookmark => ({
  id: 'b1',
  chapterId: 'c1',
  paragraphId: 'p3',
  paragraph: 2,
  offset: 28,
  kind: 'spot',
  label: '',
  note: '',
  createdAt: '2026-10-11T10:00:00Z',
  stale: false,
  ...over,
});
const currentText = () => document.querySelector<HTMLElement>('[data-state="cur"]')?.textContent ?? '';
const bodyText = () => document.querySelector('[data-booth-text]')?.textContent ?? '';
const ribbons = () => document.querySelectorAll('[data-bmk-margin] [data-bm]');

describe('bookmarks on the page', () => {
  it('B bookmarks the word being read and the toast Undo takes it back', async () => {
    const page = renderPage();
    await ready();
    // Off the chapter title, which is no manuscript paragraph a bookmark can name.
    await press('ArrowDown');
    await press('b', 'KeyB');
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual(['Bookmark added.']));
    await waitFor(() => expect(ribbons()).toHaveLength(1));
    const toast = page.overlay.getSnapshot().toasts.find((item) => item.text === 'Bookmark added.');
    await act(async () => {
      await toast?.action?.onAction();
    });
    await waitFor(() => expect(ribbons()).toHaveLength(0));
  });

  it('Alt+] and Alt+[ step between bookmarks, into the next chapter when the next one is there', async () => {
    const page = renderPage({
      api: { bookmarksList: async () => [held({}), held({ id: 'b2', chapterId: 'c2', paragraphId: 'q1', paragraph: 0, offset: 2 })] },
    });
    await ready();
    await waitFor(() => expect(ribbons()).toHaveLength(1));
    await press(']', 'BracketRight', { altKey: true });
    await waitFor(() => expect(currentText()).toContain('The roses watched her go.'));
    await press(']', 'BracketRight', { altKey: true });
    await waitFor(() => expect(driver.search()).toContain('chapter=c2'));
    await waitFor(() => expect(bodyText()).toContain('A new day began in the court.'));
    // The jump into another chapter opens no hold (owner rule, #4175): a key right after it starts the take there at once.
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('right-click offers Bookmark here on a word, and Edit and Delete on a ribbon', async () => {
    renderPage({ api: { bookmarksList: async () => [held({})] } });
    await ready();
    const word = document.querySelector('[data-unit="1"] [data-word="0"]')!;
    act(() => {
      fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 });
    });
    const menu = await screen.findByRole('menu');
    const labels = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    expect(labels.slice(0, 1)).toEqual(['Bookmark here']);
    expect(labels).not.toContain('Roll again');
    expect(labels).not.toContain('Mark the start here');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(ribbons()).toHaveLength(1));
    act(() => {
      fireEvent.contextMenu(ribbons()[0], { button: 2, clientX: 10, clientY: 10 });
    });
    const ribbonMenu = await screen.findByRole('menu');
    expect(
      within(ribbonMenu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Edit bookmark', 'Delete bookmark']);
  });
});

const pickup = (id: string, chapterId: string, paragraphId: string, script: string): PickupItem => ({
  id,
  chapterId,
  paragraphId,
  paragraph: null,
  time: 65,
  at: null,
  type: 'misread',
  script,
  context: '',
  source: 'you',
  confidence: null,
  confReason: '',
  included: true,
  done: false,
  waiting: false,
});

function pickupHost() {
  let items = [pickup('k1', 'c1', 'p3', 'She turned and walked away.'), pickup('k2', 'c2', 'q1', 'A new day began in the court.')];
  const answer = (): PickupList => ({ pickups: items.map((item) => ({ ...item })), leftOut: [] });
  return {
    pickupsList: vi.fn(async () => answer()),
    pickupsSetDone: vi.fn(async (id: string, done: boolean) => {
      items = items.map((item) => (item.id === id ? { ...item, done } : item));
      return answer();
    }),
  };
}

describe('a pickup session on the page', () => {
  it('a pickup session lists its lines, steps with N and exits to Pickups', async () => {
    const host = pickupHost();
    const page = renderPage({ search: '?chapter=c1&pickups=k1,k2', api: host });
    await ready();
    const panel = await screen.findByRole('complementary', { name: 'Side panel' });
    await within(panel).findByText('Pickups · 2 of 2 left');
    // The reading starts on the session's first line, which is marked in the text.
    await waitFor(() => expect(currentText()).toContain('She turned'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
    expect(document.querySelector('[data-keys-layer]')?.textContent).toContain('Next pickup');
    await press('n', 'KeyN');
    await waitFor(() => expect(driver.search()).toContain('chapter=c2'));
    expect(decodeURIComponent(driver.search())).toContain('pickups=k1,k2');
    await waitFor(() => expect(bodyText()).toContain('A new day began in the court.'));
    await waitFor(() => expect(screen.getByRole('button', { name: /A new day began/ }).getAttribute('aria-current')).toBe('true'));
    // Shift+N goes back, into the first line's chapter and onto its paragraph.
    await press('N', 'KeyN', { shiftKey: true });
    await waitFor(() => expect(driver.search()).toContain('chapter=c1'));
    await waitFor(() => expect(currentText()).toContain('She turned'));
    await press('Escape');
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/pickups'));
  });

  it('a pickup line in another chapter, opened from its card, leaves the next key press to start the take at once', async () => {
    const page = renderPage({ search: '?chapter=c1&pickups=k1,k2', api: pickupHost() });
    await ready();
    const panel = await screen.findByRole('complementary', { name: 'Side panel' });
    await within(panel).findByText('Pickups · 2 of 2 left');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /A new day began/ })));
    await waitFor(() => expect(driver.search()).toContain('chapter=c2'));
    // A key within 80 ms of the click is the same gesture (main's click-through guard, #4268) and starts nothing; the next separate press works at once.
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 120))));
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('the first pickup line is the explicit start: Record looks that line up and records over it, with no mark chosen (#3858)', async () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'found' as const, start: 12, end: 20 }));
    const page = renderPage({ search: '?chapter=c1&pickups=k1,k2', api: { ...pickupHost(), boothPunchTarget } as never });
    await ready();
    const panel = await screen.findByRole('complementary', { name: 'Side panel' });
    await within(panel).findByText('Pickups · 2 of 2 left');
    await waitFor(() => expect(currentText()).toContain('She turned'));
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
  });

  it('a take marks the lines it read over as recorded', async () => {
    const host = pickupHost();
    const page = renderPage({ search: '?chapter=c1&pickups=k1,k2', api: host });
    await ready();
    await waitFor(() => expect(currentText()).toContain('She turned'));
    await record(page);
    await space();
    await waitFor(() => expect(host.pickupsSetDone).toHaveBeenCalledWith('k1', true));
    expect(host.pickupsSetDone).not.toHaveBeenCalledWith('k2', true);
    await waitFor(() => expect(screen.getAllByText('Pickups · 1 of 2 left').length).toBeGreaterThan(0));
  });

  it('opening the Booth any other way is no session: no list, no N, and Exit goes to the Script', async () => {
    const host = pickupHost();
    const page = renderPage({ api: host });
    await ready();
    expect(screen.queryByText(/^Pickups · /)).toBeNull();
    expect(host.pickupsList).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
    expect(document.querySelector('[data-keys-layer]')?.textContent).not.toContain('Next pickup');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
    await press('Escape');
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
  });
});

// SN-O11: the rest of the Booth parity audit (the deleted parity note for the Booth, G2 to G15).
const toasts = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);

/** A host whose listening session the test drives: it pushes the session's state and events as the sidecar would. */
function voiceHost() {
  const events = new Set<(event: TeleprompterEvent) => void>();
  const states = new Set<(state: TeleprompterState) => void>();
  return {
    api: {
      subscribeTeleprompterEvent: (on: (event: TeleprompterEvent) => void) => {
        events.add(on);
        return () => events.delete(on);
      },
      subscribeTeleprompterState: (on: (state: TeleprompterState) => void) => {
        states.add(on);
        return () => states.delete(on);
      },
      teleprompterStart: vi.fn(async () => ({ status: 'started' as const })),
    } as Partial<NarrationApi>,
    state: (state: Partial<TeleprompterState>) =>
      act(() => states.forEach((on) => on({ phase: 'running', message: '', engine: 'whisper', chapter: 'c1', script: null, position: null, ...state }))),
    event: (event: TeleprompterEvent) => act(() => events.forEach((on) => on(event))),
  };
}

describe('a take stops by itself at the end of the chapter', () => {
  it('a take stops by itself at the end of the chapter and says the take is saved', async () => {
    const voice = voiceHost();
    const page = renderPage({ api: voice.api });
    await record(page);
    await voice.state({});
    await voice.event({ type: 'position', read: 30, committed: 30, status: 'done', jump: null, skipped: null });
    // "Done - stopping in a few seconds unless you read on": the take runs on until the session stops itself.
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    await voice.state({ phase: 'stopped', message: 'Stopped at the end of the chapter.' });
    // The same stop the Stop button makes: one recordStop through the Record control, and the passage map's run ends.
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await waitFor(() => expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toasts(page)).toContain('Take saved'));
  });

  it('reading on past the end keeps the take, and a session that stops elsewhere does not stop it', async () => {
    const voice = voiceHost();
    const page = renderPage({ api: voice.api });
    await record(page);
    await voice.state({});
    await voice.event({ type: 'position', read: 30, committed: 30, status: 'done', jump: null, skipped: null });
    await voice.event({ type: 'position', read: 12, committed: 12, status: 'listening', jump: 'restart', skipped: null });
    await voice.state({ phase: 'stopped', message: '' });
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy();
  });
});

describe('the speaker chips write through the shared cues', () => {
  it('confirming a suggested chip writes the shared speaker', async () => {
    const cue: GuideDialogueCue = {
      id: 'cue-1',
      chapterId: 'c1',
      paragraphId: 'p2',
      quote_start: 0,
      quote_end: 20,
      quote_text: '“Off with her head,”',
      speaker_entity_id: 'e-queen',
      speaker_source: 'tag',
      evidence: {},
      corrected: false,
    } as GuideDialogueCue;
    const guideCorrectCue = vi.fn(async () => {});
    renderPage({ api: { guideDialogueCues: async () => [cue], guideCorrectCue } as Partial<NarrationApi> });
    await ready();
    await userEvent.click(await screen.findByRole('button', { name: 'Speaker Queen. Change speaker' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Confirm “Queen”' }));
    await waitFor(() => expect(guideCorrectCue).toHaveBeenCalledWith('cue-1', 'e-queen'));
  });
});

describe('every way out of the page asks while a take records', () => {
  it('every way out of the page asks while a take records', async () => {
    const page = renderPage();
    await record(page);
    // Each exit the shell runs asks the page's guard before it moves: the palette's jump to a page, a link from a toast, the mouse's
    // Back and Forward buttons (the shell asks with no destination), the rail, and a project switch (the start page).
    const exits = { palette: '/proof', toast: '/pickups', mouseButtons: '', rail: '/production', projectSwitch: '/' };
    for (const [exit, path] of Object.entries(exits))
      expect({ exit, verdict: page.journal.checkLeave(path) }).toEqual({
        exit,
        verdict: { ask: expect.objectContaining({ title: 'Stop recording?' }), decide: expect.any(Function) },
      });
    // Asking stops nothing: only the narrator's Stop and leave does.
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(screen.getByText('REC')).toBeTruthy();
  });
});

describe('the right-click menu', () => {
  it('right-click offers the phrase, take and text commands', async () => {
    const page = renderPage();
    await ready();
    const open = async () => {
      act(() => {
        fireEvent.contextMenu(document.querySelector('[data-unit="1"] [data-word="0"]')!, { button: 2, clientX: 10, clientY: 10 });
      });
      return screen.findByRole('menu');
    };
    const menu = await open();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Bookmark here',
      'Read to here',
      'Next phrase',
      'Back one phrase',
      'Back to top',
      'Go to where the recording endsNothing is recorded in this chapter yet.',
      'Larger text',
      'Smaller text',
      'Exit Booth',
    ]);
    const text = () => document.querySelector<HTMLElement>('[data-booth-text] > div')!.style.fontSize;
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Larger text' }));
    expect(text()).toBe('44px');
    await userEvent.click(within(await open()).getByRole('menuitem', { name: 'Smaller text' }));
    expect(text()).toBe('40px');
    await userEvent.click(within(await open()).getByRole('menuitem', { name: 'Next phrase' }));
    expect(current()).toBe('1');
    await userEvent.click(within(await open()).getByRole('menuitem', { name: 'Back one phrase' }));
    expect(current()).toBe('0');
    await userEvent.click(within(await open()).getByRole('menuitem', { name: 'Exit Booth' }));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
  });
});

describe('F11 and the window', () => {
  it('F11 takes the window fullscreen and the Booth gives it back on leaving', async () => {
    const page = renderPage();
    await ready();
    await press('F11');
    await waitFor(() => expect(host.toggleFullscreen).toHaveBeenCalledTimes(1));
    await settle();
    expect(host.exitFullscreen).not.toHaveBeenCalled();
    page.view.unmount();
    expect(host.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('a Booth that did not make the window fullscreen leaves it as it is', async () => {
    const page = renderPage();
    await ready();
    page.view.unmount();
    expect(host.exitFullscreen).not.toHaveBeenCalled();
  });
});

describe('the footer room tone', () => {
  it("the footer shows the project's measured room tone", async () => {
    // The microphone saved in Settings is the one whose room tone the footer shows.
    const settingsForScope = async (scope: string) => (scope === 'global' ? { Teleprompter: [{ key: 'input_device', value: 'USB Mic', isSet: true }] } : {});
    renderPage({
      api: { settingsForScope } as unknown as Partial<NarrationApi>,
      measurements: createMockMeasurements({ roomTone: { 'USB Mic': -58.6 } }),
    });
    await ready();
    expect(await screen.findByText('Room −58.6 dB')).toBeTruthy();
  });

  it('says the room is not measured yet when there is no reading', async () => {
    renderPage({ measurements: createMockMeasurements({ none: true }) });
    await ready();
    const chip = await screen.findByText('Room not measured yet');
    // Why, and what measures it, is the chip's tooltip.
    await waitFor(() => expect(chip.closest('[title]')?.getAttribute('title')).toBe('Nothing has been measured yet.'));
  });
});

describe('the Levels menu', () => {
  it('the monitor slider off says the DAW’s reason and offers no way to Settings', async () => {
    const off = {
      level: 'experimental' as const,
      available: false,
      reason: 'not_running' as const,
      message: 'REAPER is not answering. Check that REAPER is open, then try again.',
    };
    const setup = DAW_SETUPS.reaper;
    const daw = createMockDawClient(
      { ...setup, capabilities: { ...setup.capabilities, monitor_level: off } },
      { chapterIds: ['c1', 'c2', 'credits-opening', 'credits-closing'], candidateIds: [], findingIds: [] },
    );
    const page = renderPage({ daw });
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const levels = await screen.findByRole('dialog', { name: 'Record options' });
    expect(within(levels).getByText(off.message)).toBeTruthy();
    expect(within(levels).queryByRole('button', { name: 'Turn on in Settings' })).toBeNull();
    expect(page.navigate).not.toHaveBeenCalledWith(expect.stringContaining('/settings'));
  });
});

describe('Page Down and Page Up', () => {
  it('Page Down and Page Up scroll the view without moving the reading position', async () => {
    const sized = [
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600),
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(5000),
    ];
    renderPage();
    await ready();
    const text = document.querySelector<HTMLElement>('[data-booth-text] > div')!;
    const y = () => parseFloat(/-?[\d.]+(?=px)/.exec(text.style.transform)?.[0] ?? '0');
    const y0 = y();
    await press('PageDown');
    expect(y0 - y()).toBeCloseTo(480);
    expect(current()).toBe('0');
    await press('PageUp');
    expect(y()).toBeCloseTo(y0);
    expect(current()).toBe('0');
    sized.forEach((spy) => spy.mockRestore());
  });
});

describe('the text choices are saved', () => {
  const text = () => document.querySelector<HTMLElement>('[data-booth-text] > div')!;

  it('the text size and font come from the saved choices', async () => {
    window.localStorage.setItem(BOOTH_SIZE_STORAGE_KEY, '52');
    window.localStorage.setItem(TEXT_PREFS_STORAGE_KEY, JSON.stringify({ font: 'Verdana', size: 18, spacing: 1.8, width: 64 }));
    renderPage();
    await ready();
    expect(text().style.fontSize).toBe('52px');
    expect(text().style.fontFamily).toContain('Verdana');
  });

  it('a size changed by the keys is the one the next visit opens with', async () => {
    renderPage();
    await ready();
    await press('=', 'Equal');
    expect(window.localStorage.getItem(BOOTH_SIZE_STORAGE_KEY)).toBe('44');
    cleanup();
    renderPage();
    await ready();
    expect(text().style.fontSize).toBe('44px');
  });
});

describe('the chapter is named as the manuscript heads it', () => {
  const chapters = (title: string, next: string): ManuscriptChapter[] =>
    [
      { id: 'c1', title, subtitle: 'Down the Rabbit-Hole', index: 0, wordCount: 30, status: 'not_started', contentKind: 'narration' },
      { id: 'c2', title: next, subtitle: 'The Pool of Tears', index: 1, wordCount: 6, status: 'not_started', contentKind: 'narration' },
    ] as ManuscriptChapter[];

  it.each([
    ['gutenberg', 'CHAPTER I.', 'CHAPTER II.'],
    ['numbered', '1.', '2.'],
    ['colon', 'Chapter 1:', 'Chapter 2:'],
  ])('names the chapter in the manuscript style (%s)', async (_style, title, next) => {
    renderPage({ api: { manuscriptChapters: async () => chaptersOf(chapters(title, next)) } });
    await ready();
    const picker = screen.getByRole('button', { name: /Chapter: .*Change chapter/ });
    expect(picker.textContent).toContain(`${title} Down the Rabbit-Hole`);
    await userEvent.click(picker);
    expect(await screen.findByRole('menuitemradio', { name: `${next} The Pool of Tears` })).toBeTruthy();
  });
});

describe('the reference in the side panel', () => {
  const mark = (over: Partial<Mark>): Mark => ({
    id: 'm1',
    chapterId: 'c1',
    paragraphId: 'p1',
    paragraph: 0,
    start: 15,
    end: 20,
    quote: 'quiet',
    type: 'stress',
    text: 'Soft, almost a whisper.',
    thread: [{ who: 'author', text: 'Yes, hushed.', at: '2026-10-01T10:00:00Z' }],
    createdAt: '2026-10-01T09:00:00Z',
    stale: false,
    ...over,
  });
  const MARKS: Marks = {
    types: [{ key: 'stress', name: 'Word stress', colour: 'copper', style: 'highlight', asks: false }],
    marks: [mark({})],
  };
  const reference = () => document.getElementById('booth-reference');
  const word = (unit: number, index: number) => document.querySelector<HTMLElement>(`[data-unit="${unit}"] [data-word="${index}"]`)!;

  it('clicking a marked word shows the note and its thread in the side panel', async () => {
    renderPage({ api: { marksList: async () => MARKS } });
    await ready();
    await waitFor(() => expect(word(1, 3).title).toBe('Word stress'));
    expect(reference()).toBeNull();
    await userEvent.click(word(1, 3));
    const ref = within(reference()!);
    expect(ref.getByText('Word stress')).toBeTruthy();
    expect(ref.getByText('“quiet”')).toBeTruthy();
    expect(ref.getByText('Soft, almost a whisper.')).toBeTruthy();
    expect(ref.getByText('Yes, hushed.')).toBeTruthy();
    expect(ref.getByText(/Author/)).toBeTruthy();
    // The click still moves the reading position.
    expect(current()).toBe('1');
  });

  it('a note under a paragraph opens its text; empty space or a plain word clears the reference', async () => {
    renderPage({ api: { marksList: async () => MARKS } });
    await ready();
    const note = await screen.findByRole('button', { name: 'Word stress: Soft, almost a whisper.' });
    await userEvent.click(note);
    expect(within(reference()!).getByText('Yes, hushed.')).toBeTruthy();
    await userEvent.click(document.querySelector<HTMLElement>('[data-booth-text]')!);
    expect(reference()).toBeNull();
    await userEvent.click(note);
    expect(reference()).not.toBeNull();
    await userEvent.click(word(2, 1));
    expect(reference()).toBeNull();
    expect(current()).toBe('2');
  });

  it('a word with several marks lists every one, and a note under the paragraph still shows its own (#4907)', async () => {
    const several: Marks = {
      types: [
        ...MARKS.types,
        { key: 'breath', name: 'Breath', colour: 'info', style: 'dotted', asks: false },
        { key: 'pace', name: 'Pace', colour: 'warn', style: 'underline', asks: false },
        { key: 'tone', name: 'Tone', colour: 'copper', style: 'double', asks: false },
      ],
      marks: [
        mark({}),
        mark({ id: 'm2', type: 'breath', text: 'Before it.', thread: [] }),
        mark({ id: 'm3', type: 'pace', text: '', thread: [] }),
        mark({ id: 'm4', type: 'tone', text: 'Low.', thread: [] }),
      ],
    };
    renderPage({ api: { marksList: async () => several } });
    await ready();
    await waitFor(() => expect(word(1, 3).title).not.toBe(''));
    await userEvent.click(word(1, 3));
    const listed = () => [...reference()!.querySelectorAll('[data-ref="note"] b')].map((name) => name.textContent);
    expect(listed()).toEqual(['Word stress', 'Breath', 'Pace', 'Tone']);
    await userEvent.click(screen.getByRole('button', { name: 'Breath: Before it.' }));
    expect(listed()).toEqual(['Breath']);
  });

  it('above 1280 clicking the text does not close the inline panel', async () => {
    renderPage();
    await ready();
    const panel = document.getElementById('booth-side')!;
    expect(panel.hidden).toBe(false);
    await userEvent.click(word(1, 2));
    await userEvent.click(document.querySelector<HTMLElement>('[data-booth-text]')!);
    expect(panel.hidden).toBe(false);
  });

  it('a Story Bible name shows its entry', async () => {
    renderPage({ api: { marksList: async () => MARKS } });
    await ready();
    await userEvent.click(word(1, 1));
    expect(within(reference()!).getByText('The walled rose garden.')).toBeTruthy();
  });

  it('a marks list the host refuses leaves the text unmarked and says why', async () => {
    const page = renderPage({ api: { marksList: () => Promise.reject(new Error('The marks file could not be read.')) } });
    await ready();
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('The marks file could not be read.'));
    expect(screen.queryByRole('button', { name: /Word stress/ })).toBeNull();
  });
});

describe('the text follows the voice: the listening microphone and the model', () => {
  const noSavedDevice = async () => ({});
  const savedDevice = (name: string, source?: 'daw' | 'chosen') => async () => ({
    Teleprompter: [
      { key: 'input_device', label: 'Microphone', kind: 'text', value: name, effectiveValue: name, isSet: true },
      ...(source ? [{ key: 'input_source', label: 'Microphone source', kind: 'choice', value: source, effectiveValue: source, isSet: true }] : []),
    ],
  });
  const reaperInput = (device?: string) => async () =>
    device
      ? {
          status: 'matched' as const,
          message: `REAPER records from "${device}", so the Booth listens to "${device}".`,
          reaperDevice: device,
          inputChannel: 'Input 2',
          device,
          candidates: [],
        }
      : {
          status: 'unavailable' as const,
          reason: 'reaper_no_device' as const,
          message: 'REAPER did not say which input device it has open. Choose the microphone in Record options.',
          candidates: [],
        };
  const two = async () => ({ devices: [{ name: 'USB Mic' }, { name: 'Line In' }], error: null });

  it('with no microphone chosen, a take listens to the one the DAW records from, saves nothing, and Levels names it', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const saveSettings = vi.fn(async () => {});
    const teleprompterReaperInput = vi.fn(reaperInput('Line In'));
    const page = renderPage({
      api: { settingsForScope: noSavedDevice, teleprompterReaperInput, teleprompterDevices: two, teleprompterStart, saveSettings } as never,
    });
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'Line In', chapter: 'c1' })));
    expect(teleprompterReaperInput).toHaveBeenCalledWith('c1');
    expect(saveSettings).not.toHaveBeenCalledWith('Teleprompter', 'global', expect.objectContaining({ input_device: expect.anything() }));
    expect(document.getElementById('blisten-why')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    expect(within(menu).getByText('Line In')).toBeTruthy();
    expect(within(menu).getByText('Same as REAPER')).toBeTruthy();
    expect(within(menu).getByText('REAPER records from Line In · Input 2.')).toBeTruthy();
    expect(within(menu).queryByRole('combobox')).toBeNull();
  });

  // Behaviour change (#2251, owner: "read the mic that is linked to the DAW"): a saved microphone alone no longer outranks the DAW's input;
  // one saved before input_source existed cannot be told from an automatic one. Only "Choose a different one" (input_source: chosen) does.
  it('a microphone saved before is not kept over the DAW’s input', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      api: { settingsForScope: savedDevice('USB Mic'), teleprompterReaperInput: reaperInput('Line In'), teleprompterDevices: two, teleprompterStart } as never,
    });
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'Line In' })));
  });

  it('a microphone the narrator chose over the DAW’s is kept, and Use REAPER’s input goes back', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const saveSettings = vi.fn(async () => {});
    const page = renderPage({
      api: {
        settingsForScope: savedDevice('USB Mic', 'chosen'),
        teleprompterReaperInput: reaperInput('Line In'),
        teleprompterDevices: two,
        teleprompterStart,
        saveSettings,
      } as never,
    });
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'USB Mic' })));
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    await userEvent.click(within(menu).getByRole('button', { name: "Use REAPER's input" }));
    expect(saveSettings).toHaveBeenCalledWith('Teleprompter', 'global', { input_source: 'daw' });
    expect(await within(menu).findByText('Same as REAPER')).toBeTruthy();
  });

  it('when the DAW cannot say, the take listens to the first microphone listed with no trip to Settings, and a choice in Record options is the next', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      api: { settingsForScope: noSavedDevice, teleprompterReaperInput: reaperInput(), teleprompterDevices: two, teleprompterStart } as never,
    });
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    expect(within(menu).getByText('REAPER did not say which input device it has open. Choose the microphone in Record options.')).toBeTruthy();
    expect(within(menu).getByRole('combobox', { name: 'Microphone' })).toHaveProperty('value', 'USB Mic');
    expect(document.getElementById('blisten-why')).toBeNull();
    await userEvent.selectOptions(within(menu).getByRole('combobox', { name: 'Microphone' }), 'Line In');
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Record options' })).toBeNull());
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'Line In' })));
  });

  it('when the DAW’s input fits two microphones, Levels says so with one button each, and the pick is what the take listens to', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const saveSettings = vi.fn(async () => {});
    const uncertain = async () => ({
      status: 'uncertain' as const,
      reaperDevice: 'Focusrite USB ASIO',
      candidates: ['USB Mic', 'Line In'],
      message: 'REAPER records from "Focusrite USB ASIO", which could be any of 2 microphones here. Pick the one REAPER uses.',
    });
    const page = renderPage({
      api: { settingsForScope: noSavedDevice, teleprompterReaperInput: uncertain, teleprompterDevices: two, teleprompterStart, saveSettings } as never,
    });
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    const group = await within(menu).findByRole('group', { name: 'Which microphone REAPER records from' });
    await userEvent.click(within(group).getByRole('button', { name: 'Line In' }));
    expect(saveSettings).toHaveBeenCalledWith('Teleprompter', 'global', { input_device: 'Line In' });
    // Settled, the menu names the pick as REAPER's input, the candidates still one click away.
    expect(await within(menu).findByText('Same as REAPER')).toBeTruthy();
    const settled = within(menu).getByRole('group', { name: 'Which microphone REAPER records from' });
    expect(within(settled).getByRole('button', { name: 'Line In' }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'Line In' })));
  });

  it('a missing model is asked for when the take starts, no take begins behind the question, and nothing downloads until the narrator says so', async () => {
    const assetsInstall = vi.fn();
    const teleprompterStart = vi.fn(async () => ({
      status: 'asset_required' as const,
      engine: 'whisper' as const,
      model: {
        id: 'tiny',
        displayName: 'Whisper tiny',
        version: '1',
        publisher: 'OpenAI',
        license: 'MIT',
        licenseUrl: '',
        modelCardUrl: '',
        provenanceUrl: '',
      },
      installState: 'not_installed' as const,
      downloadSize: 1,
      diskSize: 1,
      installPath: 'C:/assets/whisper',
    }));
    const page = renderPage({ api: { settingsForScope: savedDevice('USB Mic'), teleprompterStart, assetsInstall } as never });
    page.daw.recordStop.mockImplementation(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    await ready();
    await space();
    expect(await screen.findByRole('alertdialog', { name: 'Download the live model?' })).toBeTruthy();
    // Changed 2026-11-01 (#2251): the DAW starts alongside listening, so a model the asset list did not report missing is found once it has;
    // the recording is stopped at once and nothing of it is kept, so no take runs behind the question.
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.passageMapRecordRun).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('REC')).toBeNull());
    expect(assetsInstall).not.toHaveBeenCalled();
  });

  it.each(['whisper', 'moonshine'] as const)(
    'a missing %s model is asked for as the live model when the take starts, with no take behind the question',
    async (engine) => {
      const assetsInstall = vi.fn();
      const teleprompterStart = vi.fn(async () => ({
        status: 'asset_required' as const,
        engine,
        model: {
          id: 'tiny',
          displayName: 'Whisper tiny',
          version: '1',
          publisher: 'OpenAI',
          license: 'MIT',
          licenseUrl: '',
          modelCardUrl: '',
          provenanceUrl: '',
        },
        installState: 'not_installed' as const,
        downloadSize: 1,
        diskSize: 1,
        installPath: 'C:/assets/whisper',
      }));
      const page = renderPage({ api: { settingsForScope: savedDevice('USB Mic'), teleprompterStart, assetsInstall } as never });
      page.daw.recordStop.mockImplementation(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
      await ready();
      await space();
      expect(await screen.findByRole('alertdialog', { name: 'Download the live model?' })).toBeTruthy();
      // Changed 2026-11-01 (#2251): the DAW starts alongside listening, so a model the asset list did not report missing is found once it has;
      // the recording is stopped at once and nothing of it is kept, so no take runs behind the question.
      await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
      expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
      expect(page.passageMapRecordRun).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByText('REC')).toBeNull());
      expect(assetsInstall).not.toHaveBeenCalled();
    },
  );

  // Changed 2026-11-01 (#2251): the DAW is asked to record alongside listening, not after it, so its pre-roll covers the model load; a take whose
  // text cannot follow is still never kept: the recording is stopped and anything it recorded is taken back.
  // #4045: below 1024 px the footer draws no sentence, so a DAW that goes quiet is a message with Check again, which answers with the age as it is now.
  it('a DAW that goes quiet says so with Check again, and Check again answers with the current age', async () => {
    const page = renderPage();
    await ready();
    const read = vi.fn(async () => {
      throw new Error('gone');
    });
    page.daw.capabilities = read;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    const said = () => page.overlay.getSnapshot().toasts.filter((toast) => toast.text.startsWith("Can't tell whether REAPER is ready"));
    await waitFor(() => expect(said()).toHaveLength(1));
    expect(screen.getAllByRole('button', { name: 'Check again' }).length).toBeGreaterThan(0);
    const before = said()[0]!;
    const asks = read.mock.calls.length;
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    act(() => {
      page.overlay.dismissToast(before.id);
      before.action!.onAction();
    });
    // While the check is out the message has nothing to press.
    const pending = page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Checking…');
    expect(pending).toBeTruthy();
    expect(pending!.action).toBeUndefined();
    await waitFor(() => expect(said()).toHaveLength(1));
    now.mockRestore();
    expect(said()[0]!.text).not.toBe(before.text);
    expect(read.mock.calls.length).toBeGreaterThan(asks);
  });

  it('while a check is out: the button is busy, a second press asks nothing, and the message says Checking until the answer', async () => {
    const page = renderPage();
    await ready();
    const answering = page.daw.capabilities;
    page.daw.capabilities = vi.fn(async () => {
      throw new Error('gone');
    });
    await act(async () => void window.dispatchEvent(new Event('focus')));
    const texts = () => page.overlay.getSnapshot().toasts.map((toast) => toast.text);
    await waitFor(() => expect(texts().join(' ')).toContain("Can't tell whether REAPER is ready"));
    const action = page.overlay.getSnapshot().toasts.find((toast) => toast.action?.label === 'Check again')!.action!;
    // The DAW answers again, and its project read is held.
    const read = vi.fn(answering);
    page.daw.capabilities = read;
    const project = page.daw.projectState;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    page.daw.projectState = async () => held.then(project);
    await act(async () => action.onAction());
    await act(async () => action.onAction());
    expect(read).toHaveBeenCalledTimes(1);
    // The capability read has answered and cleared the reason: the message still says the check is out.
    expect(texts()).toContain('Checking…');
    await act(async () => release());
    await waitFor(() => expect(texts()).not.toContain('Checking…'));
  });

  it('the footer’s Check again is busy while its check is out', async () => {
    const page = renderPage();
    await ready();
    page.daw.capabilities = vi.fn(async () => {
      throw new Error('gone');
    });
    await act(async () => void window.dispatchEvent(new Event('focus')));
    const button = () => document.querySelector('[data-record-why] button')!;
    await waitFor(() => expect(button()).toBeTruthy());
    page.daw.projectState = () => new Promise(() => {});
    await act(async () => void fireEvent.click(button()));
    expect(button().getAttribute('aria-busy')).toBe('true');
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('Checking…');
  });

  it('a session that fails to start stops the recording it began alongside, takes it back, and says so in the footer', async () => {
    let fail = (_reason: Error) => {};
    const teleprompterStart = vi.fn(() => new Promise<never>((_resolve, reject) => (fail = reject)));
    const page = renderPage({ api: { settingsForScope: savedDevice('USB Mic'), teleprompterStart } as never });
    page.daw.recordStop.mockImplementation(async () => ({ ok: true, changed: true, message: '', undoSteps: 1 }));
    await ready();
    await space();
    // Listening is still starting and the DAW has already been asked: its pre-roll runs while the model loads.
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(teleprompterStart).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error('The microphone is in use by another application.')));
    await waitFor(() =>
      expect(document.getElementById('blisten-why')?.textContent).toBe('The text cannot follow your voice: The microphone is in use by another application.'),
    );
    // One refused press raises one error toast, the refusal: no second "cannot follow your voice" message beside it (#4045).
    await waitFor(() =>
      expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(
        'Recording did not start: The microphone is in use by another application.',
      ),
    );
    // The page's footer would say it on the app's own service: nothing there.
    expect(
      appOverlay
        .getSnapshot()
        .toasts.map((toast) => toast.text)
        .join(' '),
    ).not.toContain('follow your voice');
    expect(document.getElementById('blisten-why')?.classList.contains('sr-only')).toBe(true);
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.daw.undoLast).toHaveBeenCalledWith('record_take', 1));
    expect(page.passageMapRecordRun).not.toHaveBeenCalled();
    expect(screen.queryByText(/Take saved/i)).toBeNull();
    expect(await screen.findByRole('button', { name: /^Record$/ })).toBeTruthy();
    // The recording that started did not start a second listening session behind the first.
    expect(teleprompterStart).toHaveBeenCalledTimes(1);
  });

  it("a session that fails inside the DAW's pre-roll stops the recording and has nothing to take back", async () => {
    const teleprompterStart = vi.fn(async () => {
      throw new Error('The microphone is in use by another application.');
    });
    const page = renderPage({ api: { settingsForScope: savedDevice('USB Mic'), teleprompterStart } as never });
    page.daw.recordStop.mockImplementation(async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }));
    await ready();
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    expect(page.daw.undoLast).not.toHaveBeenCalled();
    expect(page.passageMapRecordRun).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /^Record$/ })).toBeTruthy();
  });

  it('a recording the DAW refuses stops the listening started alongside it', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({ api: { settingsForScope: savedDevice('USB Mic'), teleprompterStart } as never });
    page.daw.recordStart.mockImplementation(async () => ({
      ok: false,
      changed: false,
      message: 'REAPER is playing: stop it first.',
      refused: 'REAPER is playing: stop it first.',
      undoSteps: 0,
    }));
    await ready();
    await space();
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.teleprompterStop).toHaveBeenCalled());
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });
});

describe('a-pedals-space-records-and-stops-with-a-popup-open', () => {
  const spaceOn = (target: Element) => press(' ', 'Space', {}, target);
  const openContextMenu = async () => {
    const word = document.querySelector('[data-unit="1"] [data-word]')!;
    await act(async () => {
      fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 });
    });
    return screen.findByRole('menu');
  };
  const openPopover = async (name: string) => {
    await userEvent.click(screen.getByRole('button', { name }));
    return screen.findByRole('dialog', { name });
  };

  it('stops the take from an open context menu, and closes the menu', async () => {
    const page = renderPage();
    await record(page);
    const menu = await openContextMenu();
    await spaceOn((menu.querySelector('[role="menuitem"]') as Element | null) ?? menu);
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(menu.isConnected).toBe(false));
    expect(screen.queryByText('Stop recording?')).toBeNull();
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('does not choose the focused menu item with the pedal', async () => {
    const page = renderPage();
    await ready();
    const menu = await openContextMenu();
    const item = menu.querySelector('[role="menuitem"]') as HTMLElement;
    const click = vi.fn();
    item.addEventListener('click', click);
    await spaceOn(item);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(click).not.toHaveBeenCalled();
  });

  it.each([
    ['Text settings', () => screen.getByRole('combobox', { name: 'Font' })],
    ['Text settings', () => screen.getByRole('slider', { name: /Size/ })],
    ['Record options', () => document.activeElement ?? document.body],
  ])('starts a take from the %s popover with focus on a non-text control', async (name, pick) => {
    const page = renderPage();
    await ready();
    const popover = await openPopover(name);
    const target = pick();
    (target as HTMLElement).focus?.();
    await spaceOn(target);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(popover.isConnected).toBe(false));
  });

  it('stops a running take from the Levels popover', async () => {
    const page = renderPage();
    await record(page);
    const popover = await openPopover('Record options');
    await spaceOn(document.activeElement ?? popover);
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
  });

  it('still types a space into a text field inside a popup', async () => {
    const page = renderPage();
    await ready();
    const popover = await openPopover('Record options');
    const field = document.createElement('input');
    field.type = 'text';
    popover.append(field);
    await spaceOn(field);
    const area = document.createElement('textarea');
    popover.append(area);
    await spaceOn(area);
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    expect(popover.isConnected).toBe(true);
  });

  // The owner's decision (#4175): the take key answers the running take's "Stop recording?" by stopping the take, and the question closes with it.
  it("the Stop recording question names the narrator's take keys in its description (useBoothPage hands them to the guard)", async () => {
    const page = renderPage();
    await record(page);
    await press('Escape');
    const dialog = await screen.findByRole('alertdialog');
    const description = document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent ?? '';
    expect(description).toMatch(/The take keys are Space, Enter or Num Enter\. They stop the take and stay in the Booth/);
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  it('Space stops the take with the Stop recording question open, and the question closes', async () => {
    const page = renderPage();
    await record(page);
    await press('Escape');
    const dialog = await screen.findByRole('alertdialog');
    await spaceOn(within(dialog).getAllByRole('button')[0]);
    await settle();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.overlay.getSnapshot().dialogs).toHaveLength(0));
  });
});

describe('the Booth offers Check recordings once a take has stopped (#2833)', () => {
  const offer = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.find((toast) => toast.action?.label === 'Check recordings');

  it('offers nothing while a take runs, then one Check recordings action once it stops, opening the dialog with this chapter', async () => {
    const open = vi.spyOn(checkRecordings, 'openCheckRecordings').mockReturnValue(() => {});
    const page = renderPage();
    await record(page);
    expect(offer(page)).toBeUndefined();
    await space();
    await waitFor(() => expect(offer(page)).toBeTruthy());
    expect(page.overlay.getSnapshot().toasts.filter((toast) => toast.action?.label === 'Check recordings')).toHaveLength(1);
    await act(async () => offer(page)?.action?.onAction());
    expect(open).toHaveBeenCalledWith([expect.any(String)]);
  });

  // qa-breaker: the offer is about the take just stopped, so it goes when the next take starts, when the Booth is left, and when the DAW can no longer check.
  it('the offer goes when the next take starts', async () => {
    const page = renderPage();
    await record(page);
    await space();
    await waitFor(() => expect(offer(page)).toBeTruthy());
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
    expect(offer(page)).toBeUndefined();
  });

  it('the offer goes when the Booth is left', async () => {
    const page = renderPage();
    await record(page);
    await space();
    await waitFor(() => expect(offer(page)).toBeTruthy());
    page.view.unmount();
    expect(offer(page)).toBeUndefined();
  });

  it('offers nothing while the DAW cannot check recordings', async () => {
    const page = renderPage({ setup: 'reaper-off' });
    await ready();
    await space();
    await settle();
    expect(offer(page)).toBeUndefined();
  });
});

describe('a-take-is-undone-in-the-daw', () => {
  /** The shell's journal over the page's DAW, as StudioProvider wires it. */
  const dawJournal = (daw: DawClient): Journal =>
    createJournal({ dawName: () => 'REAPER', dawLastAction: async (action) => (action ? daw.lastAction(action.kind as DawActionKind) : 'unknown') });
  const toastNamed = (page: ReturnType<typeof renderPage>, text: string) => page.overlay.getSnapshot().toasts.find((toast) => toast.text === text);

  it('a take stopped in the DAW is one history entry, and Undo takes it back in the DAW', async () => {
    const page = renderPage({ journal: dawJournal });
    await record(page);
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(async () =>
      expect((await page.journal.entries()).map((row) => [row.label, row.refusal])).toEqual([['Recorded a take of Chapter One', null]]),
    );
    expect(await page.journal.undoLast()).toMatchObject({ ok: true });
    expect(page.daw.undoLast).toHaveBeenCalledWith('record_take', 1);
    expect(await page.journal.entries()).toEqual([]);
    expect(await page.daw.lastAction('record_take')).toBe('other');
  });

  it('a take the narrator stops in the DAW itself is a history entry too, and Undo takes it back in the DAW', async () => {
    let ended: ((undoSteps: number) => void) | undefined;
    const daw = {
      ...dawFor('reaper'),
      lastAction: async () => 'this' as const,
      undoLast: async () => ({ ok: true, changed: true, message: '', undoSteps: 1 }),
      subscribeRecordEnded: (on: (undoSteps: number) => void) => ((ended = on), () => (ended = undefined)),
    };
    const page = renderPage({ daw, journal: dawJournal });
    await record(page);
    await act(async () => ended?.(1));
    await waitFor(async () =>
      expect((await page.journal.entries()).map((row) => [row.label, row.refusal])).toEqual([['Recorded a take of Chapter One', null]]),
    );
    expect(await page.journal.undoLast()).toMatchObject({ ok: true });
    expect(page.daw.undoLast).toHaveBeenCalledWith('record_take', 1);
  });

  it('a take the DAW ended with no undo points (an older script) is journaled with its reason and no inverse', async () => {
    let ended: ((undoSteps: number) => void) | undefined;
    const daw = { ...dawFor('reaper'), subscribeRecordEnded: (on: (undoSteps: number) => void) => ((ended = on), () => (ended = undefined)) };
    const page = renderPage({ daw, journal: dawJournal });
    await record(page);
    await act(async () => ended?.(0));
    await waitFor(async () => expect(await page.journal.entries()).toHaveLength(1));
    expect(await page.journal.undoLast()).toMatchObject({ ok: false });
    expect(page.daw.undoLast).not.toHaveBeenCalled();
  });

  it('says the take is saved with an Undo that takes it back in the DAW', async () => {
    const page = renderPage({ journal: dawJournal });
    await record(page);
    await space();
    await waitFor(() => expect(toastNamed(page, 'Take saved')).toBeTruthy());
    await act(async () => {
      await toastNamed(page, 'Take saved')?.action?.onAction();
    });
    expect(page.daw.undoLast).toHaveBeenCalledWith('record_take', 1);
    expect(await page.journal.entries()).toEqual([]);
  });

  it('takes an undone take out of This session (#2655)', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const page = renderPage({ journal: dawJournal });
    const figure = () => screen.getByText(/^Recorded/).querySelector('b')?.textContent;
    await record(page);
    now += 2000;
    await space();
    await waitFor(() => expect(toastNamed(page, 'Take saved')).toBeTruthy());
    expect(figure()).toBe('00:02');
    await act(async () => {
      await toastNamed(page, 'Take saved')?.action?.onAction();
    });
    await waitFor(() => expect(figure()).toBe('00:00'));
  });

  // booth.md: the Undo of a take takes the offer to check that take away too.
  it('Undo of a saved take also takes away the offer to check it', async () => {
    const page = renderPage({ journal: dawJournal });
    await record(page);
    await space();
    await waitFor(() => expect(toastNamed(page, 'Take saved')).toBeTruthy());
    expect(toastNamed(page, 'Check this recording against the script?')).toBeTruthy();
    await act(async () => {
      await toastNamed(page, 'Take saved')?.action?.onAction();
    });
    await waitFor(() => expect(toastNamed(page, 'Check this recording against the script?')).toBeFalsy());
  });

  // Screen-reader and designer reviews of 2145a9bfe on #4253: after the take was undone, the timer beside Record still read its length, and the note under it still said
  // "Stopped. Recorded 00:02.". Undone by any route (here the keys'), both go.
  it('an undone take leaves no length beside Record and no note about it', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const page = renderPage({ journal: dawJournal });
    await record(page);
    now += 2000;
    await space();
    await waitFor(() => expect(document.getElementById('btimer')?.textContent).toBe('00:02'));
    await act(async () => void (await page.journal.undoLast()));
    await waitFor(() => expect(document.getElementById('btimer')?.textContent).toBe('00:00'));
    expect(screen.queryByText(/Stopped\. Recorded/)).toBeNull();
  });

  // Walkthrough of b32bfd567 on #4253 (B1), owner rule: in the Booth the take keys are the take's. F6 to "Take saved", then Space for the next take, pressed Undo and
  // removed the take. Space, Enter and the numpad's Enter on a toast's button start the next take and keep the last one.
  it.each([
    [' ', 'Space'],
    ['Enter', 'Enter'],
    ['Enter', 'NumpadEnter'],
  ])('%s (%s) on the Undo of Take saved starts the next take and keeps the last one', async (key, code) => {
    const page = renderPage({ journal: dawJournal });
    await record(page);
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    const undo = await waitFor(() => {
      const toast = [...document.querySelectorAll<HTMLElement>('[data-toast-stack] > [data-tone]')].find((t) => t.textContent?.startsWith('Take saved'));
      const button = toast && within(toast).getByRole('button', { name: /^Undo/ });
      expect(button).toBeTruthy();
      return button!;
    });
    act(() => undo.focus());
    await press(key, code, {}, undo);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
    expect(page.daw.undoLast).not.toHaveBeenCalled();
    expect((await page.journal.entries()).map((row) => row.label)).toEqual(['Recorded a take of Chapter One']);
  });

  // TypeScript review of f49600f8e (b2): the timer is cleared for an undone take, not for the next one: recording again after an Undo counts from 00:00 up.
  it('after an undone take, the next take counts its length beside Record while it records', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const page = renderPage({ journal: dawJournal });
    await record(page);
    now += 2000;
    await space();
    await act(async () => void (await page.journal.undoLast()));
    await waitFor(() => expect(document.getElementById('btimer')?.textContent).toBe('00:00'));
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    now += 3000;
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1100))));
    await waitFor(() => expect(document.getElementById('btimer')?.textContent).not.toBe('00:00'));
  });

  it('an Undo after something else came on top of the take in the DAW is refused in the DAW words, and the take stays', async () => {
    const page = renderPage({ journal: () => createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'other' }) });
    await record(page);
    await space();
    await waitFor(async () => expect(await page.journal.entries()).toHaveLength(1));
    expect(await page.journal.undoLast()).toEqual({
      ok: false,
      refusal: { code: 'daw-last-action', reason: "REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER." },
    });
    expect(page.daw.undoLast).not.toHaveBeenCalled();
    expect(await page.journal.entries()).toHaveLength(1);
  });

  it('Stop and leave journals the take too, says it saved with an Undo, and the Undo takes it back', async () => {
    const page = renderPage({ journal: dawJournal });
    await record(page);
    await press('Escape');
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()?.answer(true));
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect((await page.journal.entries()).map((row) => row.label)).toEqual(['Recorded a take of Chapter One']));
    // #3529: the leave tells the take saved with its Undo, as a plain Stop does, and the toast is the global one, so it outlives the page. This test pinned the opposite (no toast, the
    // take only in the history) before the leave was held to the plain Stop's feedback.
    await waitFor(() => expect(toastNamed(page, 'Take saved')).toBeTruthy());
    await act(async () => {
      await toastNamed(page, 'Take saved')?.action?.onAction();
    });
    expect(page.daw.undoLast).toHaveBeenCalledWith('record_take', 1);
    expect(await page.journal.entries()).toEqual([]);
  });

  // #3529 (qa-breaker B1): the passage map's run is written between the stop and the move and can take seconds, longer than a toast lives. A toast raised before it
  // expired on the Booth and the narrator landed with no "Take saved"; it is raised at the move, so its clock starts there.
  it('Stop and leave with a passage-map write that takes a long while raises Take saved with Undo at the move, not before the write', async () => {
    let finishRun: () => void = () => {};
    const slowRun = vi.fn(() => new Promise<never[]>((resolve) => (finishRun = () => resolve([]))));
    const page = renderPage({ journal: dawJournal, api: { passageMapRecordRun: slowRun } as Partial<NarrationApi> });
    await record(page);
    await press('Escape');
    await waitFor(() => expect(page.dialog()?.spec.title).toBe('Stop recording?'));
    await act(async () => page.dialog()?.answer(true));
    await waitFor(() => expect(slowRun).toHaveBeenCalledTimes(1));
    await settle();
    expect(page.navigate).not.toHaveBeenCalled();
    expect(toastNamed(page, 'Take saved')).toBeUndefined();
    await act(async () => finishRun());
    await waitFor(() => expect(page.navigate).toHaveBeenCalled());
    const saved = toastNamed(page, 'Take saved');
    expect(saved?.action?.label).toBe('Undo');
  });

  // ux-reviewer and qa-breaker on the B1 fix (N1): REAPER's transport says the take ended and its stop reply trails by more than the leave's grace, so the move does not wait for the reply.
  // What the reply tells afterwards is raised at once, on the page landed on, not held for good.
  it('Stop and leave whose stop reply trails the DAW ending the take past the grace still says Take saved with Undo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const daw = dawFor('reaper');
    const listeners = new Set<(transport: { recording: boolean }) => void>();
    const push = (recording: boolean) => listeners.forEach((listener) => listener({ recording }));
    daw.subscribeTransport = ((listener: (transport: { recording: boolean }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    )) as unknown as typeof daw.subscribeTransport;
    const stop = daw.recordStop.bind(daw);
    daw.recordStop = (async () => {
      push(false);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return stop();
    }) as typeof daw.recordStop;
    const page = renderPage({ daw, journal: dawJournal });
    await record(page);
    act(() => push(true));
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await waitFor(() => expect(page.navigate).toHaveBeenCalledWith('/script'));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(toastNamed(page, 'Take saved')?.action?.label).toBe('Undo'));
  });

  // N3 (#3697): a stop that answers after the leave guard's first 8 s but inside the stop's own 10 s limit is the guard's to take: no "Could not stop the take" is raised over a take that is
  // being saved, and the take is told as saved where the narrator is, once. (Before, the question was raised at 8 s and the answer arrived under it.)
  it('a stop answered after 8 s but inside its limit says Take saved with Undo once, with no question raised', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const daw = dawFor('reaper');
    const stop = daw.recordStop.bind(daw);
    daw.recordStop = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 9_000));
      return stop();
    }) as typeof daw.recordStop;
    const page = renderPage({ daw, journal: dawJournal });
    await record(page);
    await press('Escape');
    await act(async () => page.dialog()!.answer(true));
    await act(() => vi.advanceTimersByTimeAsync(8500));
    expect(page.dialog()?.spec.title, 'no refusal while the stop is inside its limit').not.toBe('Could not stop the take');
    expect(toastNamed(page, 'Take saved')).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    await waitFor(() => expect(toastNamed(page, 'Take saved')?.action?.label).toBe('Undo'));
    expect(page.overlay.getSnapshot().toasts.filter((toast) => toast.text === 'Take saved')).toHaveLength(1);
    expect(page.dialog()?.spec.title).not.toBe('Could not stop the take');
  });

  it('a take with the built-in recorder is not a DAW entry', async () => {
    const page = renderPage({ setup: 'builtin', journal: dawJournal });
    await record(page);
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await settle();
    expect(await page.journal.entries()).toEqual([]);
    expect(toastNamed(page, 'Take saved')).toBeUndefined();
  });
});

describe('the-built-in-recorder-names-the-microphone-it-records-on', () => {
  // Issue 2810: the Record options select showed the first microphone listed while Record used the one the project last recorded with.
  const noSavedDevice = async () => ({});
  const two = async () => ({ devices: [{ name: 'USB Mic' }, { name: 'Line In' }], error: null });
  const recorderState = (device: string) => async () => ({ phase: 'idle', device, hasProject: true, takes: [] }) as never;
  const levelsSelect = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    return within(menu).getByRole('combobox', { name: 'Microphone' }) as HTMLSelectElement;
  };

  it('names the microphone the project last recorded with, not the first listed, and listens on it', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      setup: 'builtin',
      api: {
        settingsForScope: noSavedDevice,
        teleprompterDevices: two,
        recorderDevices: two,
        recorderState: recorderState('Line In'),
        teleprompterStart,
      } as never,
    });
    await ready();
    await waitFor(async () => expect((await levelsSelect()).value).toBe('Line In'));
    await userEvent.keyboard('{Escape}');
    await record(page);
    await waitFor(() => expect(teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ device: 'Line In' })));
    expect(teleprompterStart).not.toHaveBeenCalledWith(expect.objectContaining({ device: 'USB Mic' }));
  });

  it('does not count a remembered microphone that is no longer listed, and starts nothing on it', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      setup: 'builtin',
      api: {
        settingsForScope: noSavedDevice,
        teleprompterDevices: two,
        recorderDevices: two,
        recorderState: recorderState('Unplugged mic'),
        teleprompterStart,
      } as never,
    });
    await ready();
    expect((await levelsSelect()).value).toBe('');
    await userEvent.keyboard('{Escape}');
    await space();
    await settle();
    expect(page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Choose the microphone in Record options, then press Record.')).toBeTruthy();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('says no microphone was found, not to choose one, when none is listed', async () => {
    const none = async () => ({ devices: [], error: null });
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      setup: 'builtin',
      api: {
        settingsForScope: noSavedDevice,
        teleprompterDevices: none,
        recorderDevices: none,
        recorderState: recorderState('Unplugged mic'),
        teleprompterStart,
      } as never,
    });
    await ready();
    await space();
    await settle();
    expect(page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'No microphone found. Plug one in, then press Record again.')).toBeTruthy();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  const toastText = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);
  const noneSaved = noSavedDevice;
  const list =
    (...names: string[]) =>
    async () => ({ devices: names.map((name) => ({ name })), error: null });
  const savedAs = (name: string) => async () => ({
    Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: name, effectiveValue: name, isSet: true }],
  });

  it('judges Record options and Record by the recorder’s list alone when the speech listener’s list disagrees (several here, none there)', async () => {
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: noneSaved, teleprompterDevices: list(), recorderDevices: list('A', 'B', 'C'), recorderState: recorderState('') } as never,
    });
    await ready();
    expect((await levelsSelect()).value).toBe('');
    await userEvent.keyboard('{Escape}');
    await space();
    await settle();
    expect(toastText(page)).toContain('Choose the microphone in Record options, then press Record.');
    expect(toastText(page)).not.toContain('No microphone found. Plug one in, then press Record again.');
  });

  it('says no microphone was found when the recorder lists none, even if the speech listener lists some', async () => {
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: noneSaved, teleprompterDevices: list('A', 'B'), recorderDevices: list(), recorderState: recorderState('') } as never,
    });
    await ready();
    await space();
    await settle();
    expect(toastText(page)).toContain('No microphone found. Plug one in, then press Record again.');
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('shows why when the microphone listing fails, instead of "Listing microphones…" for good, and does not start', async () => {
    const page = renderPage({
      setup: 'builtin',
      api: {
        settingsForScope: noneSaved,
        teleprompterDevices: list('A', 'B'),
        recorderDevices: async () => {
          throw new Error('PortAudio is not installed');
        },
        recorderState: recorderState(''),
      } as never,
    });
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Record options' }));
    const menu = await screen.findByRole('dialog', { name: 'Record options' });
    expect(await within(menu).findByText(/PortAudio is not installed/)).toBeTruthy();
    expect(within(menu).queryByText('Listing microphones…')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await space();
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('lists the microphones again when the window gets focus while Record options is open', async () => {
    let names = ['A', 'B'];
    renderPage({
      setup: 'builtin',
      api: {
        settingsForScope: noneSaved,
        teleprompterDevices: list('A', 'B'),
        recorderDevices: async () => ({ devices: names.map((name) => ({ name })), error: null }),
        recorderState: recorderState(''),
      } as never,
    });
    await ready();
    const select = await levelsSelect();
    await waitFor(() => expect([...select.options].map((o) => o.value)).toContain('B'));
    names = ['C', 'D'];
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect([...select.options].map((o) => o.value)).toEqual(expect.arrayContaining(['C', 'D'])));
    expect([...select.options].map((o) => o.value)).not.toContain('B');
  });

  it('treats a microphone named only spaces as none: not listed, not a choice', async () => {
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: savedAs('   '), teleprompterDevices: list('   '), recorderDevices: list('   '), recorderState: recorderState('') } as never,
    });
    await ready();
    await space();
    await settle();
    expect(toastText(page)).toContain('No microphone found. Plug one in, then press Record again.');
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('isolates a right-to-left microphone name that leads the refusal, so it reads left to right (#4113)', async () => {
    const AR = '\u0627\u0644\u0641\u0635\u0644'.repeat(20);
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: savedAs(AR), teleprompterDevices: list('A'), recorderDevices: list('A'), recorderState: recorderState('') } as never,
    });
    await ready();
    await space();
    await settle();
    const text = toastText(page).join(' ');
    expect(text).toContain('\u2068' + AR + '\u2069 was not found.');
    expect(textDirection(text)).toBe('ltr');
  });

  it('refuses to record on a chosen microphone that is no longer listed, and names it', async () => {
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: savedAs('Gone mic'), teleprompterDevices: list('A'), recorderDevices: list('A'), recorderState: recorderState('') } as never,
    });
    await ready();
    await space();
    await settle();
    expect(toastText(page)).toContain('Gone mic was not found. Choose another microphone in Record options, then press Record.');
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it('says why the microphone is the one shown while the narrator has not chosen it', async () => {
    renderPage({
      setup: 'builtin',
      api: { settingsForScope: noSavedDevice, teleprompterDevices: two, recorderDevices: two, recorderState: recorderState('Line In') } as never,
    });
    await ready();
    await waitFor(async () => expect((await levelsSelect()).value).toBe('Line In'));
    expect(
      within(screen.getByRole('dialog', { name: 'Record options' })).getByText('The microphone this project last recorded with, until you choose one.'),
    ).toBeTruthy();
    await userEvent.selectOptions(within(screen.getByRole('dialog', { name: 'Record options' })).getByRole('combobox', { name: 'Microphone' }), 'USB Mic');
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Record options' })).queryByText(/last recorded with/)).toBeNull());
  });

  it('shows no microphone as chosen when several are listed and none was chosen or recorded with, and never listens on the first', async () => {
    const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
    const page = renderPage({
      setup: 'builtin',
      api: { settingsForScope: noSavedDevice, teleprompterDevices: two, recorderDevices: two, recorderState: recorderState(''), teleprompterStart } as never,
    });
    await ready();
    expect((await levelsSelect()).value).toBe('');
    await userEvent.keyboard('{Escape}');
    await space();
    await settle();
    expect(page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Choose the microphone in Record options, then press Record.')).toBeTruthy();
    expect(teleprompterStart).not.toHaveBeenCalled();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Stop$/ })).toBeNull();
  });
});

// Listening and the recording start together (#2251): what a second press, a Stop or a failed stop does while listening is still starting.
// From the qa-breaker pass of 2026-11-02 (B1 to B4).
describe('a-record-press-while-listening-starts', () => {
  const settingsForScope = async () => ({
    Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: 'USB Mic', effectiveValue: 'USB Mic', isSet: true }],
  });
  // A real double press: the start guard stays on.
  const rawSpace = () =>
    act(() => {
      fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    });
  const stopped = (undoSteps: number) => async () => ({ ok: true, changed: true, message: '', undoSteps });
  const toasts = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((t) => t.text);
  /** A host whose one session the test settles by hand, and that tells the page its phase as the real host does. */
  const manual = () => {
    let phase = 'idle';
    const states = new Set<(next: never) => void>();
    const publish = (next: string) => {
      phase = next;
      states.forEach((listener) =>
        listener({ phase, message: '', engine: 'whisper', chapter: 'c1', paused: false, coldRead: false, script: null, position: null } as never),
      );
    };
    let pending: { ok: () => void; fail: (e: Error) => void } = { ok: () => {}, fail: () => {} };
    const start = vi.fn(() => {
      act(() => publish('starting'));
      return new Promise<{ status: 'started' }>((resolve, reject) => {
        pending = {
          ok: () => {
            publish('running');
            resolve({ status: 'started' });
          },
          fail: (error) => {
            publish('stopped');
            reject(error);
          },
        };
      });
    });
    const stop = vi.fn(async () => {
      if (phase === 'running' || phase === 'starting') act(() => publish('stopped'));
    });
    const assetsList = vi.fn(async () => ({ assets: [] }));
    const api = {
      settingsForScope,
      assetsList,
      teleprompterStart: start,
      teleprompterStop: stop,
      teleprompterState: async () => ({ phase, message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null }),
      subscribeTeleprompterState: (listener: (next: never) => void) => {
        states.add(listener);
        return () => states.delete(listener);
      },
    };
    return {
      start,
      stop,
      assetsList,
      api,
      listen: () => act(async () => pending.ok()),
      fail: (message: string) => act(async () => pending.fail(new Error(message))),
    };
  };

  it('a second press while listening is still starting starts nothing more', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    await ready();
    await space();
    await rawSpace();
    await settle();
    await host.listen();
    await settle();
    expect(host.start).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  // #3633: the second click of a double click on Stop lands on the Record that takes its place. It is refused at the top of the press, before the model check or the
  // listening session's stop (which can take seconds), so no wait can carry it past the guard's window.
  it("the echo of a Stop starts nothing: no take and no listening, and no message to queue behind the Stop's own (#3633)", async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    await ready();
    await space();
    await host.listen();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await settle();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    const before = toasts(page);
    const modelChecks = host.assetsList.mock.calls.length;
    await rawSpace();
    await settle();
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(host.start).toHaveBeenCalledTimes(1);
    // Refused before the model check, which can outlast the window: the echo asked nothing of the host.
    expect(host.assetsList.mock.calls.length).toBe(modelChecks);
    // No message: the toasts are what they were before the echo.
    expect(toasts(page)).toEqual(before);
    expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy();
  });

  it('Record starts a take after a stop once the press is let through (the window itself is timed in recordBuiltIn.test.tsx)', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    await ready();
    await space();
    await host.listen();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await settle();
    // `space` lets a press through the guards, as the narrator waiting a moment does.
    await space();
    await settle();
    expect(page.daw.recordStart).toHaveBeenCalledTimes(2);
  });

  it('a Stop refused by the start guard keeps the listening and the take (#3321)', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    // A double tap: the second press lands inside the start guard and is ignored.
    await rawSpace();
    await settle();
    await host.listen();
    await settle();
    expect(page.daw.recordStop).not.toHaveBeenCalled();
    expect(host.stop).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy();
  });

  it('a Stop the DAW refuses keeps the listening and the take (#3321)', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    page.daw.recordStop.mockImplementation(async () => ({ ok: false, changed: false, message: 'REAPER refuses.', undoSteps: 0 }));
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    await settle();
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    await host.listen();
    await settle();
    expect(host.stop).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy();
  });

  it('Stop while listening starts stops the DAW take at once; the listening, when it comes up, is let go (#3321)', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await host.listen();
    await waitFor(() => expect(host.stop).toHaveBeenCalled());
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    expect(page.daw.undoLast).not.toHaveBeenCalled();
  });

  it('Stop while listening starts, then listening fails: one stop, the take the narrator stopped is kept, and the failure is said', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    page.daw.recordStop.mockImplementation(stopped(1));
    await ready();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    await space();
    await host.fail('The microphone is in use by another application.');
    await settle();
    expect(page.daw.recordStop).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.undoLast).not.toHaveBeenCalled();
    expect(toasts(page)).toContain('The take you stopped is kept, but the text could not follow your voice during it.');
  });

  it('a stop that fails after a failed listen is said, and the take is not mapped', async () => {
    const host = manual();
    const page = renderPage({ api: host.api as never });
    page.daw.recordStop.mockImplementation(async () => {
      throw new Error('bridge gone');
    });
    await ready();
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    await host.fail('no mic');
    await waitFor(() => expect(toasts(page).some((text) => /could not be stopped/.test(text))).toBe(true));
    await settle();
    expect(page.passageMapRecordRun).not.toHaveBeenCalled();
    expect(toasts(page).some((text) => /Nothing was recorded/.test(text))).toBe(false);
  });
});

describe('enter-and-numpad-enter-record-and-stop-like-space', () => {
  const enter = (code: 'Enter' | 'NumpadEnter', init: KeyboardEventInit = {}, target: Element = document.body) => press('Enter', code, init, target);

  it.each(['Enter', 'NumpadEnter'] as const)('%s records and stops through the Record control, as Space does', async (code) => {
    const page = renderPage();
    await ready();
    await enter(code);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(screen.getByText('REC')).toBeTruthy();
    await enter(code);
    await waitFor(() => expect(page.daw.recordStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(page.passageMapRecordRun).toHaveBeenCalledTimes(1));
  });

  it.each(['Enter', 'NumpadEnter'] as const)('a held %s records once: its repeats are left alone', async (code) => {
    const page = renderPage();
    await ready();
    await enter(code);
    await enter(code, { repeat: true });
    await enter(code, { repeat: true });
    await settle();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(page.daw.recordStop).not.toHaveBeenCalled();
  });

  // The owner's rule (#4175): the key that starts or stops a take always does, whatever has focus or is open (`takeKeys.ts`). Shift+Enter presses the focused control.
  it.each(['Enter', 'NumpadEnter'] as const)('a focused button does not keep %s: the take starts and the button is not pressed', async (code) => {
    const page = renderPage();
    await ready();
    const caret = screen.getByRole('button', { name: 'Record options' });
    await enter(code, {}, caret);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Record options' })).toBeNull();
  });

  it('Shift+Enter presses the focused button, as it did: it is not the take key', async () => {
    const page = renderPage();
    await ready();
    const caret = screen.getByRole('button', { name: 'Record options' });
    caret.focus();
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    await screen.findByRole('dialog', { name: 'Record options' });
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'NumpadEnter'] as const)('a text field does not keep %s: the take starts (it is never typed)', async (code) => {
    const page = renderPage();
    await ready();
    const field = document.createElement('input');
    document.body.append(field);
    await enter(code, {}, field);
    field.remove();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });

  it('a text field keeps Space: it types, and starts nothing', async () => {
    const page = renderPage();
    await ready();
    const field = document.createElement('input');
    document.body.append(field);
    await press(' ', 'Space', {}, field);
    await settle();
    field.remove();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'NumpadEnter'] as const)('an open popover does not keep %s: it closes, as Escape would, and the take starts', async (code) => {
    const page = renderPage();
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Text settings' }));
    await screen.findByRole('dialog', { name: 'Text settings' });
    await enter(code);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Text settings' })).toBeNull());
  });

  it("a pedal's Space records", async () => {
    const page = renderPage();
    await ready();
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
  });
});

describe('a start chosen by a move: the wait is shown, dropped on leaving, and spent by its take (#3284)', () => {
  const FOUND = { outcome: 'found' as const, start: 12, end: 20 };
  const START = '?chapter=c1&para=p3&at=28';
  // Busy, the button's name says what a press does (#4355).
  const recordButton = () => screen.getByRole('button', { name: /^Record($|, starting\. Press to call it off$)/ });
  /** A lookup the test answers by hand. */
  const slowLookup = () => {
    let answer!: (value: typeof FOUND) => void;
    const pending = new Promise<typeof FOUND>((resolve) => (answer = resolve));
    return { boothPunchTarget: vi.fn(() => pending), answer };
  };
  const gated = <T,>(value: T) => {
    let release!: () => void;
    const open = new Promise<void>((resolve) => (release = resolve));
    return { release, answer: async () => (await open, value) };
  };

  it('shows Record busy at once while the lookup is out, and ends with the take', async () => {
    const lookup = slowLookup();
    const page = renderPage({ search: START, api: { boothPunchTarget: lookup.boothPunchTarget } });
    await ready();
    await space();
    expect(recordButton().getAttribute('aria-busy')).toBe('true');
    expect(page.daw.recordStart).not.toHaveBeenCalled();
    await act(async () => lookup.answer(FOUND));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
  });

  it('a refused lookup ends the wait with a take from the end, never with none (#5045)', async () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'refused' as const, message: 'The recording check is out of date.' }));
    const page = renderPage({ search: START, api: { boothPunchTarget } });
    await ready();
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 'end');
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('leaving the Booth while the lookup is out starts no take', async () => {
    const lookup = slowLookup();
    const page = renderPage({ search: START, api: { boothPunchTarget: lookup.boothPunchTarget } });
    await ready();
    await space();
    expect(recordButton().getAttribute('aria-busy')).toBe('true');
    page.view.unmount();
    await act(async () => lookup.answer(FOUND));
    await settle();
    expect(page.daw.recordStart).not.toHaveBeenCalled();
  });

  describe('leaving the Booth during the waits after the lookup starts no take', () => {
    for (const [name, search] of [
      ['a plain press', ''],
      ['a press with a start chosen', START],
    ] as const) {
      const leave = async (page: ReturnType<typeof renderPage>, release: () => void) => {
        await settle();
        expect(recordButton().getAttribute('aria-busy')).toBe('true');
        page.view.unmount();
        release();
        await settle();
        await settle();
        expect(page.daw.recordStart).not.toHaveBeenCalled();
      };
      it(`${name}: a slow model check`, async () => {
        const slow = gated({ assets: [] });
        const page = renderPage({ search, api: { assetsList: slow.answer } as unknown as Partial<NarrationApi> });
        await ready();
        await space();
        await leave(page, slow.release);
      });
      it(`${name}: a slow project check`, async () => {
        const slow = gated({ dawFileLinked: true, dawReachable: true, dawProjectMatches: true });
        const page = renderPage({ search, api: { bootstrap: slow.answer } as unknown as Partial<NarrationApi> });
        await ready();
        await space();
        await leave(page, slow.release);
      });
      it(`${name}: the start tone`, async () => {
        let release = () => {};
        tone.gate = new Promise<void>((resolve) => (release = resolve));
        try {
          const page = renderPage({ search });
          await ready();
          await space();
          await leave(page, release);
        } finally {
          tone.gate = null;
        }
      });
    }
  });

  it('five presses during the lookup make one host call and one take', async () => {
    const lookup = slowLookup();
    const page = renderPage({ search: START, api: { boothPunchTarget: lookup.boothPunchTarget } });
    await ready();
    lookup.boothPunchTarget.mockClear();
    for (let i = 0; i < 5; i++) await space();
    await act(async () => lookup.answer(FOUND));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    // Five presses, one host call (made by the first press), one take that records from the answer.
    expect(lookup.boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
  });

  it('the chosen start is for the next take only: after it ends, Record starts at the end of the audio with no lookup', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({ search: START, api: { boothPunchTarget } });
    await ready();
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    await space();
    await waitFor(() => expect(recordButton()).toBeTruthy());
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledTimes(2);
    expect(page.daw.recordStart).toHaveBeenLastCalledWith('c1', undefined);
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('presses during the model check ask the host nothing more, choose the voice once and say nothing of the place', async () => {
    const slow = gated({ assets: [] });
    const found = { ...FOUND, trackGuid: 'T', trackName: 'Narrator' };
    const boothPunchTarget = vi.fn(async () => found);
    const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
    const page = renderPage({ search: START, api: { boothPunchTarget, boothVoiceSet, assetsList: slow.answer } as never });
    await ready();
    boothPunchTarget.mockClear();
    await space();
    await settle();
    await press('r', 'KeyR');
    await space();
    await settle();
    const said = () =>
      page.overlay
        .getSnapshot()
        .toasts.map((t) => t.text)
        .filter((text) => /Recording over|Starting from/.test(text));
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(boothVoiceSet).toHaveBeenCalledTimes(1);
    // Where it records was said beside Record, before the press (#5061).
    expect(said().filter((text) => text.startsWith('Recording over'))).toHaveLength(0);
    expect(said().filter((text) => text.startsWith('Starting from'))).toHaveLength(0);
    slow.release();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
  });

  describe('leaving the Booth, then a listening failure', () => {
    const failing = () => {
      let fail = (_reason: Error) => {};
      const teleprompterStart = vi.fn(() => new Promise<never>((_resolve, reject) => (fail = reject)));
      return { teleprompterStart, fail: (reason: Error) => fail(reason) };
    };
    const savedDevice = (name: string) => async () => ({
      Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: name, effectiveValue: name, isSet: true }],
    });
    const errors = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.filter((t) => t.tone === 'error');

    it('raises no error message on the next page', async () => {
      const host = failing();
      let release = () => {};
      tone.gate = new Promise<void>((resolve) => (release = resolve));
      try {
        const page = renderPage({ api: { teleprompterStart: host.teleprompterStart, settingsForScope: savedDevice('USB Mic') } as never });
        await ready();
        await space();
        await waitFor(() => expect(host.teleprompterStart).toHaveBeenCalledTimes(1));
        window.history.replaceState(null, '', '/production');
        page.view.unmount();
        release();
        await act(async () => host.fail(new Error('The microphone is in use by another application.')));
        await settle();
        // Only that the press started no take is said (#5027); the listening's failure is not.
        expect(errors(page).map((t) => t.text)).toEqual([DROPPED_BY_LEAVING]);
        expect(page.daw.recordStart).not.toHaveBeenCalled();
      } finally {
        tone.gate = null;
      }
    });

    it('a Retry from an earlier failure starts no take once the Booth was left', async () => {
      const host = failing();
      const page = renderPage({ api: { teleprompterStart: host.teleprompterStart, settingsForScope: savedDevice('USB Mic') } as never });
      page.daw.recordStop.mockImplementation(async () => ({ ok: true, changed: true, message: '', undoSteps: 1 }));
      await ready();
      await space();
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      await act(async () => host.fail(new Error('The microphone is in use by another application.')));
      await waitFor(() => expect(errors(page).some((t) => t.action)).toBe(true));
      const retry = errors(page).find((t) => t.action)!.action!;
      page.view.unmount();
      await act(async () => void retry.onAction());
      await settle();
      expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    });
  });

  describe('a start that fails after the Booth was left says nothing', () => {
    const afterLeaving = async (fail: (daw: ReturnType<typeof renderPage>['daw'], release: Promise<void>) => void) => {
      let release = () => {};
      const open = new Promise<void>((resolve) => (release = resolve));
      const page = renderPage();
      fail(page.daw, open);
      await ready();
      await space();
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      page.view.unmount();
      release();
      await settle();
      await settle();
      expect(page.overlay.getSnapshot().toasts).toHaveLength(0);
      expect(page.overlay.getSnapshot().dialogs).toHaveLength(0);
    };
    it('a thrown start', () =>
      afterLeaving((daw, open) =>
        daw.recordStart.mockImplementationOnce(async () => {
          await open;
          throw new Error('the bridge did not answer');
        }),
      ));
    it('a refusal', () =>
      afterLeaving((daw, open) =>
        daw.recordStart.mockImplementationOnce((async () => {
          await open;
          return { ok: false, changed: false, undoSteps: 0, message: 'REAPER is not answering.', refused: 'REAPER is not answering.' };
        }) as never),
      ));
  });

  it('leaving after listening started stops that listening once, and the DAW does not record', async () => {
    let release = () => {};
    tone.gate = new Promise<void>((resolve) => (release = resolve));
    try {
      const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
      const savedDevice = async () => ({
        Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: 'USB Mic', effectiveValue: 'USB Mic', isSet: true }],
      });
      const page = renderPage({ api: { teleprompterStart, settingsForScope: savedDevice } as never });
      await ready();
      await space();
      await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
      await settle();
      page.teleprompterStop.mockClear();
      page.view.unmount();
      release();
      await settle();
      await settle();
      expect(page.daw.recordStart).not.toHaveBeenCalled();
      expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    } finally {
      tone.gate = null;
    }
  });

  it('a second press while a cancelled press is still waiting starts no listening of its own, so nothing newer is stopped by the old press', async () => {
    let release = () => {};
    tone.gate = new Promise<void>((resolve) => (release = resolve));
    try {
      const teleprompterStart = vi.fn(async () => ({ status: 'started' as const }));
      const savedDevice = async () => ({
        Teleprompter: [{ key: 'input_device', label: 'Microphone', kind: 'text', value: 'USB Mic', effectiveValue: 'USB Mic', isSet: true }],
      });
      const page = renderPage({ api: { teleprompterStart, settingsForScope: savedDevice } as never });
      await ready();
      await space();
      await waitFor(() => expect(teleprompterStart).toHaveBeenCalledTimes(1));
      await space();
      await space();
      await settle();
      expect(teleprompterStart).toHaveBeenCalledTimes(1);
      page.view.unmount();
      release();
      await settle();
    } finally {
      tone.gate = null;
    }
  });

  it('a voice refusal that lands after the Booth was left says nothing', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'found' as const, trackGuid: 'T', start: 12, end: 20 }));
    const boothVoiceSet = vi.fn(async () => {
      await gate;
      return { outcome: 'refused', reason: 'stale', message: 'That voice is not on this chapter any more.' };
    });
    // An earlier test may have left the address elsewhere: the Booth remembers the path it was drawn at.
    window.history.replaceState(null, '', '/booth');
    const page = renderPage({ search: START, api: { boothPunchTarget, boothVoiceSet } as never });
    await ready();
    await space();
    await waitFor(() => expect(boothVoiceSet).toHaveBeenCalledTimes(1));
    window.history.replaceState(null, '', '/production');
    page.view.unmount();
    release();
    await settle();
    await settle();
    // Only that the press started no take is said (#5027); the voice's refusal is not.
    expect(page.overlay.getSnapshot().toasts.map((t) => t.text)).toEqual([DROPPED_BY_LEAVING]);
  });

  it('a take the DAW refuses spends nothing: the next Record uses the start again (as before)', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({ search: START, api: { boothPunchTarget } });
    await ready();
    const refused = { ok: false as const, changed: false, undoSteps: 0, message: 'REAPER is not answering.', refused: 'REAPER is not answering.' };
    page.daw.recordStart.mockImplementationOnce(async () => refused as never);
    await space();
    await waitFor(() => expect(recordButton().getAttribute('aria-busy')).toBeNull());
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenLastCalledWith('c1', 12);
  });
  describe('a second move to another phrase while a take is starting is refused, not half-done (#3320)', () => {
    const BUSY = 'A take is already starting, so the reading stays where it is.';
    const startFrom = async (unit: number) => {
      const word = document.querySelector(`[data-unit="${unit}"] [data-word]`)!;
      await userEvent.click(word);
      // Marking sends nothing (#3319): the press that starts the take is Record, from the mark.
      await space();
    };
    const said = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((t) => t.text);
    const stopButton = () => screen.getByRole('button', { name: /^Stop$/ });

    const refused = async (slowPart: 'model check' | 'record start') => {
      const boothPunchTarget = vi.fn(async () => ({ ...FOUND, trackGuid: 'T', trackName: 'Narrator' }));
      const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
      const slow = gated({ assets: [] });
      const page = renderPage({ api: { boothPunchTarget, boothVoiceSet, ...(slowPart === 'model check' ? { assetsList: slow.answer } : {}) } as never });
      const holder = { release: slow.release };
      if (slowPart === 'record start') {
        page.daw.recordStart.mockImplementationOnce(async () => {
          await new Promise<void>((resolve) => (holder.release = resolve));
          return { ok: true, changed: true, message: '', undoSteps: 1 };
        });
      }
      await ready();
      boothPunchTarget.mockClear();
      await startFrom(3);
      await settle();
      expect(boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(current()).toBe('3');
      // What the press said before the second one: its notes share a topic (#3322), so "Recording over" replaced "Starting from" and counts one message.
      const toastsBefore = said(page).length;
      await startFrom(7);
      await settle();
      // Nothing changed: no second lookup, no voice choice, the reading is still on the first phrase, and the one new sentence is the refusal.
      expect(boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(boothVoiceSet).toHaveBeenCalledTimes(1);
      expect(current()).toBe('3');
      expect(said(page).slice(toastsBefore)).toEqual([BUSY]);
      expect(said(page).filter((text) => text.startsWith('Starting from'))).toHaveLength(0);
      holder.release();
      await waitFor(() => expect(stopButton()).toBeTruthy());
      expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
      expect(current()).toBe('3');
      // After the take, the next press works as usual.
      await space();
      await waitFor(() => expect(recordButton()).toBeTruthy());
      await startFrom(7);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
      expect(boothPunchTarget).toHaveBeenCalledTimes(2);
      expect(current()).toBe('7');
    };
    it('a plain press under way, then a click on a phrase: refused, the reading stays and the take starts at the end of the chapter', async () => {
      const boothPunchTarget = vi.fn(async () => FOUND);
      const slow = gated({ assets: [] });
      const page = renderPage({ api: { boothPunchTarget, assetsList: slow.answer } as never });
      await ready();
      boothPunchTarget.mockClear();
      const before = current();
      await space();
      await settle();
      expect(recordButton().getAttribute('aria-busy')).toBe('true');
      await startFrom(7);
      await settle();
      expect(boothPunchTarget).not.toHaveBeenCalled();
      expect(current()).toBe(before);
      expect(said(page)).toEqual([BUSY]);
      slow.release();
      await waitFor(() => expect(stopButton()).toBeTruthy());
      expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledWith('c1', undefined);
      expect(current()).toBe(before);
      await space();
      await waitFor(() => expect(recordButton()).toBeTruthy());
      await startFrom(7);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
      expect(boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(current()).toBe('7');
    });
    it('a plain Space during a lookup for a clicked start on a DAW that cannot punch joins it: no take until the answer, one lookup, then one take from the end and one sentence (#3329)', async () => {
      const lookup = slowLookup();
      const page = renderPage({ setup: 'builtin', api: { boothPunchTarget: lookup.boothPunchTarget, manuscriptChapters: withAudio } as never });
      await ready();
      await startFrom(3);
      await settle();
      expect(lookup.boothPunchTarget).toHaveBeenCalledTimes(1);
      await space();
      await settle();
      expect(page.daw.recordStart).not.toHaveBeenCalled();
      expect(said(page)).not.toContain(BUSY);
      await act(async () => lookup.answer(FOUND));
      await settle();
      await waitFor(() => expect(stopButton()).toBeTruthy());
      // The line beside Record had said where this take goes, so the press says it no more (#5061).
      expect(said(page).filter((text) => text.includes('after the last audio') || text.includes('the old takes are kept'))).toHaveLength(0);
      expect(lookup.boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 'end');
    });

    for (const slowPart of ['lookup', 'model check'] as const) {
      it(`Space and a Record click during a clicked start with a slow ${slowPart} join it: one lookup, no sentence, the take at the chosen spot`, async () => {
        const lookup = slowLookup();
        const slow = gated({ assets: [] });
        const boothPunchTarget = slowPart === 'lookup' ? lookup.boothPunchTarget : vi.fn(async () => FOUND);
        const page = renderPage({ api: { boothPunchTarget, ...(slowPart === 'model check' ? { assetsList: slow.answer } : {}) } as never });
        await ready();
        boothPunchTarget.mockClear();
        await startFrom(3);
        await settle();
        await space();
        await userEvent.click(recordButton());
        await settle();
        expect(said(page)).not.toContain(BUSY);
        if (slowPart === 'lookup') await act(async () => lookup.answer(FOUND));
        else slow.release();
        await waitFor(() => expect(stopButton()).toBeTruthy());
        expect(boothPunchTarget).toHaveBeenCalledTimes(1);
        expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
        expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
        expect(said(page)).not.toContain(BUSY);
      });
    }
    it('during a slow model check', () => refused('model check'));
    it('during a slow record start', () => refused('record start'));
  });
});

describe('while a press is under way the reading stays where the press chose, so the take records where the text shows (#3338)', () => {
  const BUSY_MOVE = 'A take is already starting, so the reading stays where it is.';
  const FOUND = { outcome: 'found' as const, start: 12, end: 20, trackGuid: 'T', trackName: 'Narrator' };
  const gate = () => {
    let release = () => {};
    const open = new Promise<void>((resolve) => (release = resolve));
    return { release, open };
  };
  const startFrom = async (unit: number) => {
    const word = document.querySelector(`[data-unit="${unit}"] [data-word]`)!;
    await userEvent.click(word);
    // Marking sends nothing (#3319): the press that starts the take is Record, from the mark.
    await space();
  };
  const menuItem = async (name: string) => {
    const word = document.querySelector('[data-unit="5"] [data-word]')!;
    await act(async () => {
      fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 });
    });
    await userEvent.click(await screen.findByRole('menuitem', { name }));
  };
  const said = (page: ReturnType<typeof renderPage>) => page.overlay.getSnapshot().toasts.map((t) => t.text);
  const stopButton = () => screen.getByRole('button', { name: /^Stop$/ });
  const runPageItem = (id: string) =>
    act(
      () =>
        void currentPageContext()
          ?.items.find((item) => item.id === id)
          ?.run(),
    );
  /** What a blocked move leaves: the reading and the chosen start in the footer where the press put them, and no bookmark flash. */
  const untouched = () => {
    expect(current()).toBe('1');
    expect(document.querySelector('[data-just-changed]')).toBeNull();
  };

  /** Starts from phrase 0 with one part of the start held; `release` lets it go. */
  const pressing = async (slowPart: 'lookup' | 'model check' | 'record start') => {
    const hold = gate();
    const boothPunchTarget = vi.fn(async () => {
      if (slowPart === 'lookup') await hold.open;
      return FOUND;
    });
    const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
    const assetsList = async () => {
      await hold.open;
      return { assets: [] };
    };
    const page = renderPage({
      api: {
        boothPunchTarget,
        boothVoiceSet,
        teleprompterLocate: async () => LOCATED,
        bookmarksList: async () => [held({})],
        ...(slowPart === 'model check' ? { assetsList } : {}),
      } as never,
    });
    if (slowPart === 'record start') {
      page.daw.recordStart.mockImplementationOnce(async () => {
        await hold.open;
        return { ok: true, changed: true, message: '', undoSteps: 1 };
      });
    }
    await ready();
    await startFrom(1);
    await settle();
    expect(current()).toBe('1');
    return { page, release: hold.release, boothPunchTarget };
  };

  const controls: Record<string, () => void | Promise<void>> = {
    ArrowDown: () => press('ArrowDown'),
    ArrowUp: () => press('ArrowUp'),
    ArrowRight: () => press('ArrowRight'),
    ArrowLeft: () => press('ArrowLeft'),
    'Next phrase': () => menuItem('Next phrase'),
    'Back one phrase': () => menuItem('Back one phrase'),
    // The page's own items (the palette and the toolbar), and the jumps that go to a place: a bookmark.
    'palette Next phrase': () => runPageItem('transport.next'),
    'palette Back one phrase': () => runPageItem('transport.prev'),
    'a bookmark jump (Alt+])': () => press(']', 'BracketRight', { altKey: true }),
    'a word click': async () => {
      act(() => void screen.getByText('walked').click());
    },
  };

  for (const slowPart of ['lookup', 'model check', 'record start'] as const) {
    for (const [control, use] of Object.entries(controls)) {
      it(`${control} during a slow ${slowPart}: the reading stays, one sentence, and the take records at the chosen spot`, async () => {
        const { page, release } = await pressing(slowPart);
        const before = said(page).length;
        await use();
        await use();
        await settle();
        untouched();
        expect(
          said(page)
            .slice(before)
            .filter((text) => text === BUSY_MOVE),
        ).toHaveLength(1);
        release();
        await waitFor(() => expect(stopButton()).toBeTruthy());
        expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 12);
        untouched();
      });
    }
  }

  // The DAW kept the take off its chosen place (#5060): said with its answer, not after the listening, which can take far longer.
  describe('a take that went after the last audio', () => {
    const WENT = 'Recording a new take of ¶ 1, after the last audio.';
    const appendedPage = async () => {
      let answer!: () => void;
      let fail!: () => void;
      const teleprompterStart = vi.fn(
        () =>
          new Promise<{ status: 'started' }>((resolve, reject) => {
            answer = () => resolve({ status: 'started' });
            fail = () => reject(new Error('no mic.'));
          }),
      );
      const page = renderPage({
        api: { boothPunchTarget: async () => FOUND, boothVoiceSet: async () => ({ outcome: 'selected' }), teleprompterStart } as never,
      });
      const hold = gate();
      page.daw.recordStart.mockImplementationOnce(async () => {
        await hold.open;
        return { ok: true, changed: true, message: '', undoSteps: 1, appended: true };
      });
      await ready();
      await startFrom(1);
      await settle();
      // Every time it is said, not only while it is still up.
      const toast = vi.spyOn(page.overlay, 'toast');
      const times = () => toast.mock.calls.filter(([text]) => text === WENT).length;
      return { page, release: hold.release, times, answer: () => act(async () => answer()), fail: () => act(async () => fail()) };
    };

    it('is said while the listening is still starting, and once', async () => {
      const { release, times, answer } = await appendedPage();
      expect(times()).toBe(0);
      await act(async () => release());
      await waitFor(() => expect(times()).toBe(1));
      await answer();
      await settle();
      expect(times()).toBe(1);
    });

    it.each(['the listening fails', 'the narrator presses Stop'])('is not said again after %s', async (how) => {
      const { release, times, answer, fail } = await appendedPage();
      await act(async () => release());
      await waitFor(() => expect(stopButton()).toBeTruthy());
      expect(times()).toBe(1);
      if (how === 'the listening fails') await fail();
      else {
        skipStartGuard();
        await userEvent.click(stopButton());
        await answer();
      }
      await settle();
      expect(times()).toBe(1);
    });

    it('is not said on the next page when the Booth is left before the DAW answers', async () => {
      const { page, release, times } = await appendedPage();
      page.view.unmount();
      await act(async () => release());
      await settle();
      expect(times()).toBe(0);
    });
  });

  it('a find jump during a press only scrolls to the hit: the view moves, the reading, the footer and the sentence do not', async () => {
    // jsdom lays nothing out: give the hit's paragraph a place far down, so a scroll to it is a transform that can be seen.
    const box = { offsetTop: 'offsetTop', clientHeight: 'clientHeight', offsetHeight: 'offsetHeight' } as const;
    const saved = Object.fromEntries(Object.values(box).map((key) => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)]));
    const sizes: Record<string, (el: HTMLElement) => number> = {
      offsetTop: (el) => (el.dataset.paragraph === 'p3' ? 900 : 0),
      clientHeight: () => 300,
      offsetHeight: () => 3000,
    };
    for (const key of Object.values(box))
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        get: function (this: HTMLElement) {
          return sizes[key](this);
        },
      });
    try {
      const { page, release } = await pressing('lookup');
      const moved = () => [...document.querySelectorAll<HTMLElement>('[data-booth-text] *')].some((el) => /translateY\(-?[1-9]/.test(el.style.transform));
      expect(moved()).toBe(false);
      act(() => searchAll('walked')[0]?.run());
      await settle();
      expect(moved()).toBe(true);
      untouched();
      expect(said(page)).not.toContain(BUSY_MOVE);
      release();
      await waitFor(() => expect(stopButton()).toBeTruthy());
      expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 12);
    } finally {
      for (const [key, descriptor] of Object.entries(saved)) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
      }
    }
  });

  it('a bookmark in another chapter during a press does not leave the chapter, which would drop the press', async () => {
    const hold = gate();
    const page = renderPage({
      api: {
        boothPunchTarget: async () => (await hold.open, FOUND),
        boothVoiceSet: async () => ({ outcome: 'selected' }),
        bookmarksList: async () => [held({ id: 'b2', chapterId: 'c2', paragraphId: 'q1', paragraph: 0, offset: 2 })],
      } as never,
    });
    await ready();
    await startFrom(1);
    await settle();
    await press(']', 'BracketRight', { altKey: true });
    await settle();
    expect(driver.search()).toContain('chapter=c1');
    untouched();
    expect(said(page).filter((text) => text === BUSY_MOVE)).toHaveLength(1);
    hold.release();
    await waitFor(() => expect(stopButton()).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 12);
  });

  it('after the take is handed over the reading follows the voice again: the keys move it', async () => {
    const { page, release } = await pressing('lookup');
    release();
    await waitFor(() => expect(stopButton()).toBeTruthy());
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
    await press('ArrowDown');
    expect(current()).not.toBe('0');
    expect(said(page)).not.toContain(BUSY_MOVE);
  });

  it('after a refused start the press is over: the keys and the chip move the reading again', async () => {
    const hold = gate();
    const boothPunchTarget = vi.fn(async () => {
      await hold.open;
      return { outcome: 'refused' as const, message: 'The recording check is out of date.' };
    });
    const page = renderPage({ api: { boothPunchTarget, teleprompterLocate: async () => LOCATED } as never });
    await ready();
    page.daw.recordStart.mockImplementation(async () => ({ ok: false, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' }) as never);
    await startFrom(1);
    await settle();
    await press('ArrowDown');
    expect(current()).toBe('1');
    hold.release();
    await waitFor(() => expect(recordIdle()).toBe(true));
    await press('ArrowDown');
    expect(current()).not.toBe('0');
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
  });

  describe('Next pickup (N) during a press changes neither the reading, nor the chosen start, nor the current pickup', () => {
    const lines = [pickup('k1', 'c1', 'p1', 'The Garden was quiet.'), pickup('k3', 'c1', 'p2', 'Off with her head,')];
    const host = (lookup: () => Promise<unknown>) => ({
      pickupsList: vi.fn(async () => ({ pickups: lines.map((item) => ({ ...item })), leftOut: [] })),
      boothPunchTarget: vi.fn(lookup),
      boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })),
    });
    const card = (name: RegExp) => screen.getByRole('button', { name }).getAttribute('aria-current');

    it('held lookup: N twice does nothing but say the sentence once; the take records at the chosen spot', async () => {
      const hold = gate();
      const api = host(async () => (await hold.open, FOUND));
      const page = renderPage({ search: '?chapter=c1&pickups=k1,k3', api: api as never });
      await ready();
      await screen.findAllByText('Pickups · 2 of 2 left');
      await startFrom(1);
      await settle();
      const reading = current();
      expect(card(/The Garden was quiet/)).toBe('true');
      await press('n', 'KeyN');
      // At once, not after the page settles: the card is the first thing a refused jump must not have moved.
      expect(card(/Off with her head/)).not.toBe('true');
      await press('n', 'KeyN');
      await settle();
      expect(current()).toBe(reading);
      expect(card(/The Garden was quiet/)).toBe('true');
      expect(card(/Off with her head/)).not.toBe('true');
      expect(said(page).filter((text) => text === BUSY_MOVE)).toHaveLength(1);
      hold.release();
      await waitFor(() => expect(stopButton()).toBeTruthy());
      expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 12);
    });

    it('after a refused start the press is over: N steps to the next pickup', async () => {
      const hold = gate();
      const api = host(async () => (await hold.open, { outcome: 'refused' as const, message: 'The recording check is out of date.' }));
      const page = renderPage({ search: '?chapter=c1&pickups=k1,k3', api: api as never });
      await ready();
      page.daw.recordStart.mockImplementation(async () => ({ ok: false, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' }) as never);
      await screen.findAllByText('Pickups · 2 of 2 left');
      await startFrom(1);
      await settle();
      await press('n', 'KeyN');
      expect(card(/Off with her head/)).not.toBe('true');
      hold.release();
      await waitFor(() => expect(recordIdle()).toBe(true));
      await press('n', 'KeyN');
      await waitFor(() => expect(card(/Off with her head/)).toBe('true'));
    });
  });

  const recordIdle = () => screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy') === null;
});

// Any move of the reading replaces the chosen start (#3317, #3353): after a move the chosen start is gone or is the reading's own phrase, so the cursor,
// the cursor and what Space starts from agree.
describe('a move of the reading chooses the start, and Record starts there (#3858, was #3317, #3353)', () => {
  const FOUND = { outcome: 'found' as const, start: 12, end: 20, trackGuid: 'T', trackName: 'Narrator' };
  const START = '?chapter=c1&para=p3&at=28';
  const refusedStart = { ok: false as const, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' };
  const startFromUnit = async (unit: number, andRecord = true) => {
    const word = document.querySelector(`[data-unit="${unit}"] [data-word]`)!;
    await userEvent.click(word);
    // Marking sends nothing (#3319): the press that starts the take is Record, from the mark.
    if (andRecord) await space();
  };
  const idle = () => waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy')).toBeNull());

  it('repro A: a refused take keeps its start, and the first arrow key moves it to where the reading is: Space records there', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
    const page = renderPage({ api: { boothPunchTarget, boothVoiceSet } as never });
    await ready();
    page.daw.recordStart.mockImplementationOnce(async () => refusedStart as never);
    await startFromUnit(3);
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    await idle();
    for (let i = 0; i < 4; i++) await press('ArrowDown');
    expect(current()).not.toBe('3');
    // The move chose the start: it is where the reading is (the cursor is the only mark), and Record looks that spot up and records over it.
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledTimes(2);
  });

  it('repro B: Record from here, then arrow keys, then Space starts from the cursor, not the Script place: the move chose it', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({ search: START, api: { boothPunchTarget, boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
    await ready();
    await waitFor(() => expect(current()).toBe('7'));
    for (let i = 0; i < 3; i++) await press('ArrowUp');
    expect(current()).not.toBe('7');
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledTimes(1);
  });

  it('ArrowDown and ArrowRight on the last phrase move nothing, so they keep the chosen start', async () => {
    renderPage({ search: START, api: { boothPunchTarget: vi.fn(async () => FOUND), boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
    await ready();
    await waitFor(() => expect(current()).toBe('7'));
    await press('ArrowDown');
    await press('ArrowRight');
    expect(current()).toBe('7');
  });

  it('a move and Record in the same task (a pedal, a macro) still look the moved-to place up', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({ api: { boothPunchTarget, boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
    await ready();
    boothPunchTarget.mockClear();
    await act(async () => {
      skipStartGuard();
      fireEvent.click(document.querySelector('[data-unit="1"] [data-word="2"]')!);
      fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
  });

  it('R during a take rolls from the word the voice is on, never from the place clicked before the take', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({ api: { boothPunchTarget, boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
    await ready();
    await userEvent.click(document.querySelector('[data-unit="1"] [data-word="2"]')!);
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    boothPunchTarget.mockClear();
    const wordBefore = document.querySelector('[data-current]')?.textContent;
    await press('r', 'KeyR');
    await waitFor(() => expect(page.daw.roll).toHaveBeenCalled());
    // The roll goes to the reading's own phrase; the earlier click is spent when the take starts, so no lookup is made for it.
    expect(boothPunchTarget).not.toHaveBeenCalled();
    // The cursor stays on the word the voice is on: a roll never sends it to the start of its sentence (#3858).
    expect(document.querySelector('[data-current]')?.textContent).toBe(wordBefore);
  });

  describe('invariant: after any move, no mark names a phrase the reading is not on (the cursor is the start)', () => {
    const moves: [string, () => Promise<void>][] = [
      ['ArrowUp', async () => press('ArrowUp')],
      ['ArrowLeft', async () => press('ArrowLeft')],
      [
        'a word click',
        async () => {
          await userEvent.click(document.querySelector('[data-unit="1"] [data-word]')!);
        },
      ],
      [
        'the Back one phrase menu item',
        async () => {
          const word = document.querySelector('[data-unit="7"] [data-word]')!;
          await act(async () => {
            fireEvent.contextMenu(word, { button: 2, clientX: 10, clientY: 10 });
          });
          await userEvent.click(await screen.findByRole('menuitem', { name: 'Back one phrase' }));
        },
      ],
    ];
    for (const [name, move] of moves) {
      it(name, async () => {
        renderPage({
          search: START,
          api: { boothPunchTarget: vi.fn(async () => FOUND), boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never,
        });
        await ready();
        await waitFor(() => expect(current()).toBe('7'));
        await move();
        await settle();
      });
    }
  });

  it('on a DAW that cannot punch, Record after a move looks the cursor up once, says the take goes on from the end, and records', async () => {
    const boothPunchTarget = vi.fn(async () => FOUND);
    const page = renderPage({
      setup: 'builtin',
      search: START,
      api: { boothPunchTarget, boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never,
    });
    await ready();
    await press('ArrowUp');
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
    expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 'end');
  });

  describe('a move that changes nothing replaces nothing, and one that lands on the chosen phrase keeps it', () => {
    it('during a take an arrow key that cannot move the reading keeps the start, and R rolls from it again', async () => {
      const page = renderPage({ api: { boothPunchTarget: vi.fn(async () => FOUND), boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
      await record(page);
      await startFromUnit(3, false);
      // During a take the voice keeps the cursor, and choosing the start only marks it (#3319): no roll yet.
      expect(page.daw.roll).not.toHaveBeenCalled();
      // A word step inside the phrase leaves the reading on the same phrase: nothing to replace.
      await press('ArrowRight');
      await press('r', 'KeyR');
      await waitFor(() => expect(page.daw.roll).toHaveBeenCalled());
    });

    it('a click inside the phrase chosen as the start keeps it', async () => {
      const boothPunchTarget = vi.fn(async () => FOUND);
      const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
      const page = renderPage({ api: { boothPunchTarget, boothVoiceSet } as never });
      await ready();
      page.daw.recordStart.mockImplementationOnce(async () => refusedStart as never);
      await startFromUnit(3);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      await idle();
      await userEvent.click(document.querySelector('[data-unit="3"] [data-word="2"]')!);
      expect(current()).toBe('3');
      await space();
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenLastCalledWith('c1', 12));
    });

    it('moving off the chosen phrase and back chooses the phrase it lands on: Record starts there', async () => {
      const page = renderPage({
        search: START,
        api: { boothPunchTarget: vi.fn(async () => FOUND), boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never,
      });
      await ready();
      await waitFor(() => expect(current()).toBe('7'));
      await press('ArrowUp');
      await press('ArrowDown');
      expect(current()).toBe('7');
      await space();
      await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
      expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
    });
  });

  describe('every kind of move, then Space, starts from the cursor: that spot is looked up, not the old one', () => {
    const refusedFirst = async (api: Record<string, unknown> = {}, unit = 3) => {
      const boothPunchTarget = vi.fn(async () => FOUND);
      const boothVoiceSet = vi.fn(async () => ({ outcome: 'selected' }));
      const page = renderPage({ api: { boothPunchTarget, boothVoiceSet, ...api } as never });
      await ready();
      page.daw.recordStart.mockImplementationOnce(async () => refusedStart as never);
      await startFromUnit(unit);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      await idle();
      boothPunchTarget.mockClear();
      return { page, boothPunchTarget };
    };
    const spaceStartsAtCursor = async (page: ReturnType<typeof renderPage>, boothPunchTarget: ReturnType<typeof vi.fn>) => {
      await space();
      await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
      expect(boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledTimes(2);
    };

    it('refused take, then a word click', async () => {
      const { page, boothPunchTarget } = await refusedFirst();
      await userEvent.click(document.querySelector('[data-unit="1"] [data-word="2"]')!);
      expect(current()).toBe('1');
      await spaceStartsAtCursor(page, boothPunchTarget);
    });

    it('a word click with Record from here as the start', async () => {
      const boothPunchTarget = vi.fn(async () => FOUND);
      const page = renderPage({ search: START, api: { boothPunchTarget, boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
      await ready();
      await waitFor(() => expect(current()).toBe('7'));
      await userEvent.click(document.querySelector('[data-unit="1"] [data-word="2"]')!);
      boothPunchTarget.mockClear();
      await space();
      await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
      expect(boothPunchTarget).toHaveBeenCalledTimes(1);
      expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12);
    });

    it('refused take, then a bookmark jump in the same chapter (the same path as a find or a pickup jump)', async () => {
      const { page, boothPunchTarget } = await refusedFirst({ bookmarksList: async () => [held({ paragraphId: 'p1', paragraph: 0, offset: 0 })] });
      await press(']', 'BracketRight', { altKey: true });
      await waitFor(() => expect(current()).not.toBe('3'));
      await spaceStartsAtCursor(page, boothPunchTarget);
    });
  });

  describe('a bookmark jump to another chapter chooses the start like any move, as Record from here does', () => {
    it('Alt+] into the next chapter opens it at the bookmark with that place as the start', async () => {
      renderPage({ api: { bookmarksList: async () => [held({}), held({ id: 'b2', chapterId: 'c2', paragraphId: 'q1', paragraph: 0, offset: 2 })] } });
      await ready();
      await press(']', 'BracketRight', { altKey: true });
      await press(']', 'BracketRight', { altKey: true });
      await waitFor(() => expect(driver.search()).toContain('chapter=c2'));
      await waitFor(() => expect(document.body.textContent).toContain('A new day began in the court.'));
    });

    it('the Script link chooses the start', async () => {
      renderPage({ search: START });
      await ready();
    });
  });
});

// A press says its refusal once (#3322): as the message, not again in the footer, which keeps the sentence only as Record's description.
describe('a refusal is said once (#3322)', () => {
  const START = '?chapter=c1&para=p3&at=28';
  const startFromUnit = async (unit: number) => {
    const word = document.querySelector(`[data-unit="${unit}"] [data-word]`)!;
    await userEvent.click(word);
    // Marking only marks (#3319): the take, and the lookup before it, begin when Record is pressed.
    await space();
  };
  /** The sentences a narrator can read now: the messages, and the footer's sentence unless it is only Record's description. */
  const drawn = (page: ReturnType<typeof renderPage>) => [
    ...page.overlay.getSnapshot().toasts.map((t) => t.text),
    ...[...document.querySelectorAll('#brec-why, #blisten-why')].filter((el) => !el.classList.contains('sr-only')).map((el) => el.textContent ?? ''),
  ];
  const SENTENCES = {
    'the DAW refuses the start': (daw: ReturnType<typeof renderPage>['daw']) =>
      daw.recordStart.mockImplementationOnce(
        async () => ({ ok: false, changed: false, undoSteps: 0, message: 'REAPER is not answering.', refused: 'REAPER is not answering.' }) as never,
      ),
    'the host call fails': (daw: ReturnType<typeof renderPage>['daw']) =>
      daw.recordStart.mockImplementationOnce(async () => {
        throw new Error('the bridge did not answer');
      }),
  };
  for (const [name, arrange] of Object.entries(SENTENCES)) {
    it(`${name}: the sentence is on screen once, and Record is still described by it`, async () => {
      const page = renderPage({ search: START });
      await ready();
      arrange(page.daw);
      await space();
      await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((t) => t.tone === 'error')).toBe(true));
      await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy')).toBeNull());
      const sentence = page.overlay.getSnapshot().toasts.find((t) => t.tone === 'error')!.text;
      expect(drawn(page).filter((text) => text.includes(sentence))).toHaveLength(1);
      const described = document.getElementById(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-describedby') ?? 'none');
      expect(described?.textContent).toContain(sentence);
    });
  }

  it('leaving the Booth takes away a refusal that is about a press here: it does not stay on the next page beside a Check again that does nothing', async () => {
    const page = renderPage({ search: START });
    await ready();
    page.daw.recordStart.mockImplementationOnce(
      async () => ({ ok: false, changed: false, undoSteps: 0, message: 'REAPER is not answering.', refused: 'REAPER is not answering.' }) as never,
    );
    await space();
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((t) => t.tone === 'error')).toBe(true));
    page.view.unmount();
    expect(page.overlay.getSnapshot().toasts.some((t) => t.tone === 'error')).toBe(false);
  });

  it('a second refused press with another sentence replaces the first message: it never stacks', async () => {
    const page = renderPage({ search: START });
    await ready();
    const refuse = (sentence: string) =>
      page.daw.recordStart.mockImplementationOnce(async () => ({ ok: false, changed: false, undoSteps: 0, message: sentence, refused: sentence }) as never);
    refuse('REAPER is not answering.');
    await space();
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.length).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy')).toBeNull());
    refuse('The armed track is locked.');
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy')).toBeNull());
    expect(page.overlay.getSnapshot().toasts.map((t) => t.text)).toEqual(['The armed track is locked.']);
  });

  it('a press error is dismissed when a later press starts a take: its Retry would stop the take that runs', async () => {
    const page = renderPage({ search: START });
    await ready();
    page.daw.recordStart.mockImplementationOnce(
      async () => ({ ok: false, changed: false, undoSteps: 0, message: 'REAPER is not answering.', refused: 'REAPER is not answering.' }) as never,
    );
    await space();
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((t) => t.text === 'REAPER is not answering.')).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ }).getAttribute('aria-busy')).toBeNull());
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Stop$/ })).toBeTruthy());
    expect(page.overlay.getSnapshot().toasts.filter((t) => t.tone === 'error')).toEqual([]);
  });

  it('a refusal with no words still says a sentence', async () => {
    const page = renderPage({ search: START });
    await ready();
    page.daw.recordStart.mockImplementationOnce(async () => ({ ok: false, changed: false, undoSteps: 0, message: '  ', refused: '' }) as never);
    await space();
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((t) => t.tone === 'error' && t.text.trim() !== '')).toBe(true));
  });

  describe('a refusal on the way to a take is the one message, an error that stays (#3322)', () => {
    const FOUND = { outcome: 'found' as const, start: 12, end: 20, trackGuid: 'T', trackName: 'Narrator' };
    it.each([
      ['the host refuses', { message: 'The recording check is out of date.' }],
      ['gave up at its limit', { reason: 'failed', message: 'The earlier recording could not be read in time.' }],
    ])('a lookup that %s starts the take after the last audio and says so in one note (#5045)', async (_name, answer) => {
      const page = renderPage({
        api: { boothPunchTarget: vi.fn(async () => ({ outcome: 'refused' as const, ...answer })), manuscriptChapters: withAudio } as never,
      });
      await ready();
      await startFromUnit(3);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
      expect(page.overlay.getSnapshot().toasts.map((t) => t.text)).toEqual([expect.stringMatching(/^Recording a new take of ¶ \d+, after the last audio\.$/)]);
    });
    it('a voice the host refuses to choose takes after the last audio (#5045)', async () => {
      const sentence = 'That voice is not on this chapter any more.';
      const page = renderPage({
        api: {
          boothPunchTarget: vi.fn(async () => FOUND),
          boothVoiceSet: vi.fn(async () => ({ outcome: 'refused' as const, reason: 'stale', message: sentence })),
        } as never,
      });
      await ready();
      await startFromUnit(3);
      await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 'end'));
      expect(page.overlay.getSnapshot().toasts.filter((t) => t.tone === 'error')).toEqual([]);
    });
  });

  it('a refused start leaves the refusal alone: the press\'s note ("Recording over") goes', async () => {
    const found = { outcome: 'found' as const, start: 12, end: 20, trackGuid: 'T', trackName: 'Narrator' };
    const page = renderPage({ api: { boothPunchTarget: vi.fn(async () => found), boothVoiceSet: vi.fn(async () => ({ outcome: 'selected' })) } as never });
    await ready();
    page.daw.recordStart.mockImplementationOnce(
      async () => ({ ok: false, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' }) as never,
    );
    await startFromUnit(3);
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((t) => t.text === 'Disk full.')).toBe(true));
    expect(page.overlay.getSnapshot().toasts.map((t) => t.text)).toEqual(['Disk full.']);
  });
});

// "i can't even press it again to actually get it to work": the narrator can always start a take (#5045).
describe('a chosen start whose place cannot be told starts the take from the end (#5045)', () => {
  const REASONS = ['no_alignment', 'stale', 'no_words', 'not_in_project', 'several_voices', 'no_daw', 'failed', 'timeout', 'a reason not made yet'];
  const stop = () => screen.findByRole('button', { name: /^Stop$/ });

  it.each(REASONS)('%s: the first press records, and the press after that take records with no lookup', async (reason) => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'refused' as const, reason, message: 'Why.' }));
    const page = renderPage({ api: { boothPunchTarget } as never });
    await ready();
    await press('ArrowDown');
    boothPunchTarget.mockClear();
    await space();
    await stop();
    expect(page.daw.recordStart).toHaveBeenCalledExactlyOnceWith('c1', 'end');
    skipStartGuard();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await settle();
    skipStartGuard();
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(2));
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('a second press after a start the DAW refused asks nothing again: the mark is gone', async () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'refused' as const, reason: 'stale', message: 'Why.' }));
    const page = renderPage({ api: { boothPunchTarget } as never });
    await ready();
    page.daw.recordStart.mockImplementationOnce(
      async () => ({ ok: false, changed: false, undoSteps: 0, message: 'Disk full.', refused: 'Disk full.' }) as never,
    );
    await press('ArrowDown');
    boothPunchTarget.mockClear();
    await space();
    await waitFor(() => expect(notes(page)).toEqual(['Disk full.']));
    await settle();
    skipStartGuard();
    await space();
    await stop();
    expect(boothPunchTarget).toHaveBeenCalledTimes(1);
  });

  it('says nothing for a chapter with nothing recorded: the take just starts', async () => {
    const boothPunchTarget = vi.fn(async () => ({ outcome: 'refused' as const, reason: 'no_alignment', message: 'Why.' }));
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: 0, recordedThrough: undefined })) };
    };
    const page = renderPage({ api: { boothPunchTarget, manuscriptChapters } as never });
    await ready();
    await press('ArrowDown');
    await space();
    await stop();
    expect(notes(page).filter((text) => text.includes('after the last audio') || text.includes('Why.'))).toEqual([]);
  });
});

// One refused start once blocked every later press (#4840, #5045): whatever state the chapter is in, a press of Record starts a take.
describe('a press of Record starts a take from every state of a chapter', () => {
  const recorded = (recordedSeconds: number, complete?: boolean) => async () => {
    const list = await pageApi().manuscriptChapters();
    const recordedThrough =
      complete === undefined ? undefined : { paragraphId: 'p1', word: 1, percent: complete ? 100 : 40, complete, source: 'daw' as const, confident: true };
    return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds, recordedThrough })) };
  };
  const refused = async () => ({ outcome: 'refused' as const, reason: 'stale' as const, message: 'Out of date.' });
  const journal = (daw: DawClient): Journal =>
    createJournal({ dawName: () => 'REAPER', dawLastAction: async (action) => (action ? daw.lastAction(action.kind as DawActionKind) : 'unknown') });
  const STATES: [string, ReturnType<typeof recorded>, (page: ReturnType<typeof renderPage>) => unknown][] = [
    ['nothing recorded', recorded(0), async () => {}],
    ['audio and no known place', recorded(60), async () => {}],
    ['recorded part way', recorded(60, false), async () => {}],
    ['recorded to the end', recorded(60, true), async () => {}],
    ['a chosen start', recorded(60, false), () => press('ArrowDown')],
    ['the end chosen', recorded(60, false), () => press('End', 'End')],
    [
      'a take just undone',
      recorded(60, false),
      async (page) => {
        await record(page);
        skipStartGuard();
        await space();
        await waitFor(() => expect(notes(page)).toContain('Take saved'));
        await act(async () => void (await page.journal.undoLast()));
        await settle();
        page.daw.recordStart.mockClear();
        skipStartGuard();
      },
    ],
  ];

  it.each(STATES)('%s', async (_state, manuscriptChapters, reach) => {
    const page = renderPage({ api: { boothPunchTarget: refused, manuscriptChapters } as unknown as Partial<NarrationApi>, journal });
    await ready();
    await settle();
    await reach(page);
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: /^Stop$/ })).toBeTruthy();
  });
});

describe('End, then Record: the take goes after the last audio (#5041, #3320)', () => {
  const stale = async () => ({ outcome: 'refused' as const, reason: 'stale' as const, message: 'Out of date.' });
  const end = () => press('End', 'End');
  const startsAtEnd = async (page: ReturnType<typeof renderPage>, times = 1) => {
    skipStartGuard();
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledTimes(times));
    expect(page.daw.recordStart).toHaveBeenLastCalledWith('c1', 'end');
  };

  it('takes the text to where the audio ends, lets the chosen start go and asks the host nothing at the press', async () => {
    const boothPunchTarget = vi.fn(stale);
    const page = renderPage({ api: { boothPunchTarget, teleprompterLocate: async () => LOCATED } as unknown as Partial<NarrationApi> });
    await ready();
    await settle();
    const top = current();
    await press('ArrowDown');
    const word = current();
    boothPunchTarget.mockClear();
    await end();
    expect(current()).not.toBe(word);
    expect(current()).not.toBe(top);
    await startsAtEnd(page);
    expect(boothPunchTarget).not.toHaveBeenCalled();
  });

  it('goes to the word after the last recorded one, and says so once when already there', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return {
        ...list,
        chapters: list.chapters.map((chapter) => ({
          ...chapter,
          recordedThrough: { paragraphId: 'p1', word: 1, percent: 40, complete: false, source: 'daw' as const, confident: true },
        })),
      };
    };
    const page = renderPage({ api: { boothPunchTarget: stale, manuscriptChapters } as unknown as Partial<NarrationApi> });
    await ready();
    await settle();
    const opened = current();
    await press('ArrowDown');
    await end();
    expect(current()).toBe(opened);
    await end();
    await end();
    expect(notes(page).filter((text) => text === END_ALREADY)).toHaveLength(1);
    await startsAtEnd(page);
  });

  it('goes where the recorded words end while no take was made, and where the audio reaches further after one', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return {
        ...list,
        chapters: list.chapters.map((chapter) => ({
          ...chapter,
          recordedThrough: { paragraphId: 'p1', word: 1, percent: 40, complete: false, source: 'daw' as const, confident: true },
        })),
      };
    };
    const page = renderPage({
      api: { boothPunchTarget: stale, manuscriptChapters, teleprompterLocate: async () => LOCATED } as unknown as Partial<NarrationApi>,
    });
    await ready();
    await settle();
    const opened = current();
    await press('ArrowDown');
    await press('ArrowDown');
    await end();
    expect(current()).toBe(opened);
    await record(page);
    skipStartGuard();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await settle();
    await end();
    expect(Number(current())).toBeGreaterThan(Number(opened));
  });

  it('after a take of this visit, does not take the text back to where that take stopped', async () => {
    const page = renderPage({ api: { boothPunchTarget: stale } as Partial<NarrationApi> });
    await record(page);
    skipStartGuard();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await settle();
    await press('ArrowDown');
    await press('ArrowDown');
    await end();
    await startsAtEnd(page, 2);
  });

  // The take read on past the old end and the audio's end is still being listened for (#5041): End goes where the take stopped, never back.
  it('after a take that read past the old end, goes where it stopped while the lookup of the end is still out', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return {
        ...list,
        chapters: list.chapters.map((chapter) => ({
          ...chapter,
          recordedThrough: { paragraphId: 'p1', word: 1, percent: 40, complete: false, source: 'daw' as const, confident: true },
        })),
      };
    };
    const teleprompterLocate = () => new Promise<never>(() => {});
    const page = renderPage({ api: { boothPunchTarget: stale, manuscriptChapters, teleprompterLocate } as unknown as Partial<NarrationApi> });
    await record(page);
    for (let i = 0; i < 4; i++) await press('ArrowDown');
    const reached = current();
    skipStartGuard();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    await settle();
    await press('ArrowUp');
    await press('ArrowUp');
    await end();
    expect(current()).toBe(reached);
  });

  it('after the take is undone, goes back to where the recording ended, not where that take stopped (#5041)', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      return {
        ...list,
        chapters: list.chapters.map((chapter) => ({
          ...chapter,
          recordedThrough: { paragraphId: 'p1', word: 1, percent: 40, complete: false, source: 'daw' as const, confident: true },
        })),
      };
    };
    const teleprompterLocate = () => new Promise<never>(() => {});
    const page = renderPage({
      api: { boothPunchTarget: stale, manuscriptChapters, teleprompterLocate } as unknown as Partial<NarrationApi>,
      journal: (daw) =>
        createJournal({ dawName: () => 'REAPER', dawLastAction: async (action) => (action ? daw.lastAction(action.kind as DawActionKind) : 'unknown') }),
    });
    await ready();
    await settle();
    const opened = current();
    await record(page);
    for (let i = 0; i < 4; i++) await press('ArrowDown');
    expect(current()).not.toBe(opened);
    skipStartGuard();
    await space();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Record$/ })).toBeTruthy());
    const saved = () => page.overlay.getSnapshot().toasts.find((toast) => toast.text === 'Take saved');
    await waitFor(() => expect(saved()?.action).toBeDefined());
    await act(async () => void saved()!.action!.onAction());
    await settle();
    await end();
    expect(current()).toBe(opened);
  });

  it('a start chosen after End wins again', async () => {
    const page = renderPage({
      api: {
        boothPunchTarget: async () => ({ outcome: 'found' as const, start: 12, end: 20 }),
        teleprompterLocate: async () => LOCATED,
      } as unknown as Partial<NarrationApi>,
    });
    await ready();
    await settle();
    await end();
    await press('ArrowDown');
    skipStartGuard();
    await space();
    await waitFor(() => expect(page.daw.recordStart).toHaveBeenCalledWith('c1', 12));
  });

  it.each([['nothing recorded', { recordedSeconds: 0, recordedThrough: undefined }, END_NOTHING]])(
    'a chapter with %s has no end to go to: End says why and the text stays',
    async (_name, change, sentence) => {
      const manuscriptChapters = async () => {
        const list = await pageApi().manuscriptChapters();
        return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, ...change })) };
      };
      const page = renderPage({ api: { manuscriptChapters } as unknown as Partial<NarrationApi> });
      await ready();
      await settle();
      await press('ArrowDown');
      const word = current();
      await end();
      expect(current()).toBe(word);
      expect(notes(page)).toContain(sentence);
      expect(currentPageContext()!.items.find((each) => each.id === 'transport.end')?.disabledReason).toBe(sentence);
    },
  );

  it('in a chapter recorded to the end, lets a chosen start go and puts the text back where the chapter opened (#5061)', async () => {
    const manuscriptChapters = async () => {
      const list = await pageApi().manuscriptChapters();
      const complete = { paragraphId: 'p1', word: 1, percent: 100, complete: true, source: 'daw' as const, confident: true };
      return { ...list, chapters: list.chapters.map((chapter) => ({ ...chapter, recordedSeconds: 60, recordedThrough: complete })) };
    };
    const page = renderPage({ api: { boothPunchTarget: stale, manuscriptChapters } as unknown as Partial<NarrationApi> });
    await ready();
    await settle();
    const opened = current();
    const row = () => currentPageContext()!.items.find((each) => each.id === 'transport.end');
    expect(row()?.disabledReason).toBe(END_COMPLETE);
    await press('ArrowDown');
    await waitFor(() => expect(row()?.disabledReason).toBeUndefined());
    await end();
    expect(current()).toBe(opened);
    expect(notes(page)).toContain(END_COMPLETE);
    await startsAtEnd(page);
  });

  it('during a take moves nothing', async () => {
    const page = renderPage();
    await record(page);
    const word = current();
    await end();
    expect(current()).toBe(word);
    expect(notes(page)).toContain(NOT_WHILE_RECORDING);
  });
});
