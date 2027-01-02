// @vitest-environment jsdom
// A cold read (#2251 item 13): the Booth follows the narrator's voice with a ghost, records nothing, and the real cursor never moves
// because of it. Only the toggle, a take or leaving the Booth ends it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
// A voice choice not yet answered (`held.out`, #3657): the page's own hook otherwise.
const held = vi.hoisted(() => ({
  out: null as Promise<boolean> | null,
  punchStarting: undefined as (() => boolean) | undefined,
  // The voice asked for and the one the project has, while a choice is out.
  voices: null as { asked: string; askedGuid: string } | null,
}));
vi.mock('../voices/useBoothVoices', async (original) => {
  const actual = await original<typeof import('../voices/useBoothVoices')>();
  return {
    ...actual,
    useBoothVoices: (options: Parameters<typeof actual.useBoothVoices>[0]) => {
      held.punchStarting = options.punchStarting;
      const voices = actual.useBoothVoices(options);
      const voice = (name: string, guid: string) => ({ guid, name, key: '', narrator: false, notVoice: false, characters: [] });
      return {
        ...voices,
        ...(held.voices ? { current: voice(held.voices.asked, held.voices.askedGuid), confirmed: voice('Narrator', '{N}') } : {}),
        whenChosen: () => held.out ?? voices.whenChosen(),
      };
    },
  };
});
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import type { TeleprompterEvent, TeleprompterStartOptions } from '../../../api/contracts/teleprompter';
import { currentPageContext, type PageItem } from '../../../input/pageCommands';
import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi, TeleprompterState } from '../../../types';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { tookThisRun } from './lastPlace';
import { CHECK_OFFER, COLD_READ_CHAPTER_CHANGED, START_CALLED_OFF, START_CALLED_OFF_SENT } from '../toastSentences';
import { COLD_SETTLED, MODE_SETTLED } from './useBoothPage';
import { BoothHost, dawFor, newJournal, pageApi, latePress } from './testPage';

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  held.out = null;
  held.voices = null;
  window.localStorage.clear();
});

const IDLE: TeleprompterState = { phase: 'idle', message: '', engine: null, chapter: null, paused: false, coldRead: false, script: null, position: null };
// Chapter One's script as the tracker numbers it: the title's two words, then the three paragraphs of testPage's c1.
const SCRIPT: TeleprompterEvent = {
  type: 'script',
  chapter: { id: 'c1', title: 'Chapter One' },
  tokens: 36,
  spans: [
    { kind: 'title', id: 'c1', index: null, start: 0, count: 2 },
    { kind: 'paragraph', id: 'p1', index: 0, start: 2, count: 11 },
    { kind: 'paragraph', id: 'p2', index: 1, start: 13, count: 13 },
    { kind: 'paragraph', id: 'p3', index: 2, start: 26, count: 10 },
  ],
};
const heardAt = (read: number): TeleprompterEvent => ({ type: 'position', read, committed: read, status: 'listening', jump: null, skipped: null });

/** A host whose one session the test drives: Start and Stop answer as the host does, and the test sends what the sidecar hears. */
function fakeHost() {
  let state: TeleprompterState = IDLE;
  const states = new Set<(next: TeleprompterState) => void>();
  const events = new Set<(event: TeleprompterEvent) => void>();
  const publish = (next: Partial<TeleprompterState>) => {
    state = { ...state, ...next };
    states.forEach((listener) => listener(state));
  };
  const hear = (event: TeleprompterEvent) => {
    if (event.type === 'position') state = { ...state, position: event };
    events.forEach((listener) => listener(event));
  };
  // `holdStarts` keeps a start unanswered, before the host says anything of it or once it says it is starting, as the real host does while a model loads.
  let hold: { at: 'before' | 'starting'; released: Promise<void>; unspawned: boolean } | null = null;
  // `unspawned`: until released the sidecar is not up, and the host answers a stop and does nothing, as its Stop does with no child.
  let unspawned = false;
  const holdStarts = (at: 'before' | 'starting', ignoresStop = false) => {
    let release = () => {};
    hold = { at, released: new Promise<void>((resolve) => (release = resolve)), unspawned: ignoresStop };
    return () => act(async () => void release());
  };
  const teleprompterStart = vi.fn(async (options: TeleprompterStartOptions) => {
    const held = hold;
    if (held?.at === 'before') await held.released;
    publish({ phase: 'starting', chapter: 'c1', engine: 'whisper', coldRead: Boolean(options.coldRead), position: null });
    unspawned = Boolean(held?.unspawned);
    if (held?.at === 'starting' || unspawned) await held!.released;
    unspawned = false;
    if (state.phase !== 'starting') throw new Error('the teleprompter stopped before it was listening');
    publish({ phase: 'running' });
    hear(SCRIPT);
    if (options.startWord) hear(heardAt(options.startWord));
    return { status: 'started' as const };
  });
  // While `holdStop` is on, a stop says `stopping` and ends only at `finishStop`, as a sidecar still decoding what it heard does.
  let holdStop = false;
  const teleprompterStop = vi.fn(async () => {
    if (unspawned || (state.phase !== 'running' && state.phase !== 'starting')) return;
    publish({ phase: holdStop ? 'stopping' : 'stopped' });
  });
  const finishStop = () => act(() => publish({ phase: 'stopped' }));
  const teleprompterSaveFlags = vi.fn(async () => []);
  const api: Partial<NarrationApi> = {
    teleprompterStart,
    teleprompterStop,
    teleprompterSaveFlags,
    teleprompterState: async () => state,
    subscribeTeleprompterState: (listener) => {
      states.add(listener);
      return () => states.delete(listener);
    },
    subscribeTeleprompterEvent: (listener) => {
      events.add(listener);
      return () => events.delete(listener);
    },
  };
  return {
    api,
    holdStarts,
    phase: () => state.phase,
    teleprompterStart,
    teleprompterStop,
    teleprompterSaveFlags,
    hear: (event: TeleprompterEvent) => act(() => hear(event)),
    holdStops: () => void (holdStop = true),
    finishStop,
  };
}

/** `search` is the address: the default arrives at a chapter (Record in Booth), '' is the nav item. */
function renderPage(setup: Parameters<typeof dawFor>[0] = 'reaper', over: Partial<NarrationApi> = {}, search?: string) {
  const host = fakeHost();
  const daw = dawFor(setup);
  const recordStart = vi.spyOn(daw, 'recordStart');
  const navigate = vi.fn();
  const overlay = createOverlayService();
  const api = pageApi({ passageMapRecordRun: async () => {}, ...host.api, ...over } as Partial<NarrationApi>);
  const journal = newJournal();
  const tree = (projectFolder: string) => (
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay} search={search}>
      <BoothNextPage hasManuscript navigate={navigate} projectFolder={projectFolder} />
    </BoothHost>
  );
  const view = render(tree('/books/one'));
  // The same Booth, now on another project's folder.
  const openOtherProject = () => view.rerender(tree('/books/two'));
  return { ...host, view, recordStart, navigate, overlay, openOtherProject };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const ready = async () => {
  await screen.findByText('Nobody', { exact: false });
  await waitFor(() => expect((screen.getByRole('button', { name: /^Record$/ }) as HTMLButtonElement).disabled).toBe(false));
};
// The main button: Record, or, once the side menu picked Cold read, Cold read (Stop while one listens).
const main = () => document.getElementById('brec') as HTMLButtonElement;
const mainName = () => main().textContent;
const chooseCold = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
  const group = await screen.findByRole('radiogroup', { name: 'Main button' });
  await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
  await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
  await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
  // The narrator's own key after the choice is not the same gesture as the click on the radio (#4268): a pause, as `skipStartGuard` stands for.
  skipStartGuard();
};
const pressToggle = async () => {
  if (mainName() === 'Record') await chooseCold();
  await act(async () => void fireEvent.click(main()));
  await settle();
};
const ghost = () => document.querySelector<HTMLElement>('[data-ghost]');
const currentWord = () => {
  const word = document.querySelector<HTMLElement>('[data-current]');
  return `${word?.closest<HTMLElement>('[data-unit]')?.dataset.unit}:${word?.dataset.word}`;
};
const item = (id: string): PageItem | undefined => currentPageContext()?.items.find((entry) => entry.id === id);

describe('cold-read-is-off-by-default-and-starts-from-the-real-cursor', () => {
  it('draws Record, with no cold read choice made and no microphone badge, until the side menu picks Cold read and the button is pressed', async () => {
    const page = renderPage();
    await ready();
    expect(mainName()).toBe('Record');
    expect(screen.queryByRole('button', { name: 'Cold read' })).toBeNull();
    await chooseCold();
    expect(mainName()).toBe('Cold read');
    expect(page.teleprompterStart).not.toHaveBeenCalled();
    expect(screen.queryByText('Mic on · cold read')).toBeNull();
    expect(ghost()).toBeNull();
  });

  it('asks the host for a cold read with the engine chosen in Settings, from the real cursor, and shows the microphone is on', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    expect(page.teleprompterStart.mock.calls[0][0]).toMatchObject({ chapter: 'c1', coldRead: true, engine: 'whisper' });
    await waitFor(() => expect(mainName()).toBe('Stop'));
    expect(screen.getByText('Mic on · cold read')).toBeTruthy();
    expect(screen.queryByText('REC')).toBeNull();
    expect(page.recordStart).not.toHaveBeenCalled();
  });
});

describe('the-ghost-follows-the-voice-and-the-real-cursor-stays', () => {
  it('draws the ghost where it hears the narrator and never moves the real cursor, the progress line or the take', async () => {
    const page = renderPage();
    await ready();
    const before = currentWord();
    const progress = document.querySelector('#bprog')?.textContent;
    await pressToggle();
    await page.hear(heardAt(20));
    // The cursor walks to the word it heard (usePacedCursor), so the ghost arrives over a few frames.
    await waitFor(() => expect(ghost()?.closest('[data-paragraph]')?.getAttribute('data-paragraph')).toBe('p2'));
    await page.hear(heardAt(30));
    await waitFor(() => expect(ghost()!.closest('[data-paragraph]')?.getAttribute('data-paragraph')).toBe('p3'));
    expect(currentWord()).toBe(before);
    expect(document.querySelector('#bprog')?.textContent).toBe(progress);
  });

  it('keeps the flags it hears out of the suspected lines', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await page.hear({ type: 'flag', id: 1, kind: 'skipped', start: 3, end: 6, heard: '' });
    await pressToggle();
    await settle();
    expect(page.teleprompterSaveFlags).not.toHaveBeenCalled();
  });

  it('a click on a word moves the real cursor, not the ghost, and sends the cold read nowhere', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await page.hear(heardAt(20));
    await waitFor(() => expect(ghost()).toBeTruthy());
    const ghostBefore = ghost()!.textContent;
    const target = document.querySelector<HTMLElement>('[data-paragraph="p3"] [data-word="1"]')!;
    await act(async () => void fireEvent.click(target));
    expect(document.querySelector('[data-paragraph="p3"] [data-current]')).toBeTruthy();
    expect(ghost()!.textContent).toBe(ghostBefore);
  });
});

describe('only-the-toggle-a-take-or-leaving-ends-it', () => {
  it('a second press ends it and the ghost goes', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await page.hear(heardAt(20));
    await waitFor(() => expect(ghost()).toBeTruthy());
    await pressToggle();
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ghost()).toBeNull());
    expect(mainName()).toBe('Cold read');
    expect(screen.queryByText('Mic on · cold read')).toBeNull();
  });

  it('keeps listening past the end of the chapter', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await page.hear({ type: 'position', read: 36, committed: 36, status: 'done', jump: null, skipped: null });
    await settle();
    expect(page.teleprompterStop).not.toHaveBeenCalled();
    expect(mainName()).toBe('Stop');
  });

  it('the jump menu picks the Cold read mode and starts one: the button reads Stop, and pressing it ends the cold read and leaves the mode on Cold read', async () => {
    const page = renderPage();
    await ready();
    expect(mainName()).toBe('Record');
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    expect(page.teleprompterStart.mock.calls[0][0]).toMatchObject({ coldRead: true });
    await waitFor(() => expect(mainName()).toBe('Stop'));
    expect(page.recordStart).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    expect(mainName()).toBe('Cold read');
    // The take is the other choice: nothing recorded so far, and Record is a pick away.
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('another project opened with the Booth on screen has its own choice: Record until picked there', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    expect(mainName()).toBe('Cold read');
    page.openOtherProject();
    await waitFor(() => expect(mainName()).toBe('Record'));
  });

  it('R still starts a real take in Cold read mode: only Space and the button follow the mode', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    // A take notes its chapter, so a stale "nothing recorded" cannot send it back to the top (#3858).
    await waitFor(() => expect(tookThisRun('/books/one', 'c1')).toBe(true));
  });

  // QA round 5: a Record pressed during a cold read that is still ending, with the host start out, is a take for Escape: it asks, it does not just leave.
  it('Escape with a cold read still ending and the host start out asks "Leave while a take is starting?" and does not leave', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await waitFor(() => expect(ghost()).not.toBeNull());
    page.holdStops();
    const real = page.recordStart.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    page.recordStart.mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await waitFor(() => expect(page.overlay.getSnapshot().dialogs[0]).toBeTruthy());
    expect((page.overlay.getSnapshot().dialogs[0] as { spec: { title: string } }).spec.title).toBe('Leave while a take is starting?');
    expect(page.navigate).not.toHaveBeenCalled();
    await act(async () => release());
  });

  it('shows the cold-read mode unmistakably: the cold tone, and a hint that names the take keys and says nothing is recorded', async () => {
    renderPage();
    await ready();
    await chooseCold();
    expect(main().className).toContain('border-[var(--info)]');
    await act(async () => void main().focus());
    expect((await screen.findAllByText(/Start a cold read \(Space or Enter or Num Enter\)\. Nothing is recorded\./)).length).toBeGreaterThan(0);
  });

  it("does not blame Record for a cold read: with the recorder unavailable, the footer sentence is Record's only, and a cold read still starts", async () => {
    const page = renderPage('reaper-off');
    await screen.findByText('Nobody', { exact: false });
    await waitFor(() => expect(document.getElementById('brec-why')?.textContent).toBeTruthy());
    await chooseCold();
    expect(mainName()).toBe('Cold read');
    expect(document.getElementById('brec-why')?.textContent ?? '').toBe('');
    expect(main().getAttribute('aria-disabled')).toBeNull();
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStart.mock.calls[0][0]).toMatchObject({ coldRead: true });
  });

  it('with the mode on Cold read, Space starts the cold read instead of a take, and Space again stops it', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    expect(page.teleprompterStart.mock.calls[0][0]).toMatchObject({ coldRead: true });
    expect(page.recordStart).not.toHaveBeenCalled();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    expect(mainName()).toBe('Cold read');
  });

  it("Space on a focused Main button choice is the take's, not the radio's: the popover closes and the take starts in the mode that is chosen (#4175)", async () => {
    const page = renderPage();
    await ready();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const radio = within(await screen.findByRole('radiogroup', { name: 'Main button' })).getByRole('radio', { name: 'Cold read' });
    await act(async () => void radio.focus());
    await act(async () => void fireEvent.keyDown(radio, { key: ' ', code: 'Space' }));
    await settle();
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    // A take, not a cold read: the radio was only focused, not chosen.
    expect(screen.queryByText('Mic on · cold read')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
  });

  it('locks the Main button choice from the press while a cold read is still starting', async () => {
    let resolveStart: (value: { status: 'started' }) => void = () => {};
    const page = renderPage();
    page.teleprompterStart.mockImplementationOnce(() => new Promise((resolve) => (resolveStart = resolve)));
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(main()));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    expect(within(group).getByRole('radio', { name: 'Record' }).getAttribute('aria-disabled')).toBe('true');
    await act(async () => resolveStart({ status: 'started' }));
  });

  it.each(['Enter', 'NumpadEnter'])('with the mode on Cold read, %s starts the cold read instead of a take, and again stops it', async (code) => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Enter', code }));
    await settle();
    expect(page.teleprompterStart.mock.calls[0][0]).toMatchObject({ coldRead: true });
    expect(page.recordStart).not.toHaveBeenCalled();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Enter', code }));
    await settle();
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    expect(mainName()).toBe('Cold read');
  });

  it('with the mode back on Record, the button records again', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Record' })));
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
    await waitFor(() => expect(mainName()).toBe('Record'));
    expect(page.teleprompterStart).not.toHaveBeenCalled();
  });

  it('Escape leaves without a question and ends it', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }));
    await settle();
    expect(page.overlay.getSnapshot().dialogs).toHaveLength(0);
    expect(page.teleprompterStop).toHaveBeenCalled();
    expect(page.navigate).toHaveBeenCalled();
  });

  it('leaving the Booth any other way ends it', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    page.view.unmount();
    expect(page.teleprompterStop).toHaveBeenCalled();
  });
});

describe('a-take-pressed-during-a-cold-read', () => {
  it('asks the DAW to record at once, without waiting for the cold read to let go, then listens from the real cursor', async () => {
    const page = renderPage();
    await ready();
    await pressToggle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await page.hear(heardAt(20));
    const realCursor = currentWord();
    page.holdStops();
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await settle();
    // The cold read is still stopping, and the DAW was asked anyway (#3221): its pre-roll runs while the sidecar lets go.
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    await page.finishStop();
    await settle();
    await waitFor(() => expect(page.teleprompterStart).toHaveBeenCalledTimes(2));
    const take = page.teleprompterStart.mock.calls[1][0];
    expect(take.coldRead).toBeUndefined();
    expect(currentWord()).toBe(realCursor);
    expect(take.startWord).toBeDefined();
    expect(page.recordStart).toHaveBeenCalledTimes(1);
  });
});

describe('cold-read-in-the-jump-menu', () => {
  it('offers Start cold read, then Stop cold read, and is off during a take', async () => {
    const page = renderPage();
    await ready();
    expect(item('booth.cold-read')?.label).toBe('Start cold read');
    await act(async () => item('booth.cold-read')!.run());
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledWith(expect.objectContaining({ coldRead: true }));
    await waitFor(() => expect(item('booth.cold-read')?.label).toBe('Stop cold read'));
    await act(async () => item('booth.cold-read')!.run());
    await settle();
    await waitFor(() => expect(item('booth.cold-read')?.label).toBe('Start cold read'));
    // The jump menu left the mode on Cold read: Record is the other choice in the side menu.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Record' })));
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
    await waitFor(() => expect(mainName()).toBe('Record'));
    skipStartGuard();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Record$/ })));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalled());
    await waitFor(() => expect(item('booth.cold-read')?.disabledReason).toBe('Not while recording. Stop the take first.'));
  });
});

// #3633: the second click of a double click on Stop lands on the Cold read this button turns into. Every way a cold read starts is a start the guard refuses.
describe('the echo of a Stop never starts a cold read (#3633)', () => {
  const stopTheColdRead = async (page: ReturnType<typeof renderPage>) => {
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await act(async () => void fireEvent.click(main()));
    await settle();
    await waitFor(() => expect(mainName()).toBe('Cold read'));
    expect(page.teleprompterStop).toHaveBeenCalledTimes(1);
  };

  it('a second click on the Stop of a cold read starts nothing', async () => {
    const page = renderPage();
    await ready();
    await stopTheColdRead(page);
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    expect(mainName()).toBe('Cold read');
  });

  it('the jump menu and the mode switch right after a stop start nothing and leave the mode alone', async () => {
    const page = renderPage();
    await ready();
    await stopTheColdRead(page);
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space', ctrlKey: true, altKey: true }));
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(mainName()).toBe('Cold read');
  });

  it('the jump menu right after a take stops (the mode is Record) starts nothing and does not switch the mode', async () => {
    const page = renderPage();
    await ready();
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    skipStartGuard();
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    await waitFor(() => expect(mainName()).toBe('Record'));
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    expect(page.teleprompterStart.mock.calls.filter(([options]) => options.coldRead)).toHaveLength(0);
    expect(mainName()).toBe('Record');
  });

  it('a cold read the host ends (no press of Stop) is a stop too: the next key press starts nothing', async () => {
    const page = renderPage();
    await ready();
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await page.finishStop();
    await waitFor(() => expect(mainName()).toBe('Cold read'));
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('a cold read ended by Next chapter (the page remounts) starts no take on the next key press', async () => {
    const page = renderPage();
    await ready();
    await act(async () => void item('booth.cold-read')!.run());
    await settle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Next chapter/ })));
    await settle();
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
  });

  it('Next chapter during a cold read says it ended and keeps the mode: the next press is a cold read, never a take (#4210)', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(main()));
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Next chapter/ })));
    await settle();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(COLD_READ_CHAPTER_CHANGED);
    await waitFor(() => expect(mainName()).toBe('Cold read'));
    skipStartGuard();
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(2);
    expect(page.recordStart).not.toHaveBeenCalled();
    expect(screen.queryByText(CHECK_OFFER)).toBeNull();
  });

  it('coming back by the nav keeps Cold read from the first draw, and leaving says nothing (#4251)', async () => {
    const first = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(main()));
    await settle();
    first.view.unmount();
    expect(first.overlay.getSnapshot().toasts.map((toast) => toast.text)).not.toContain(COLD_READ_CHAPTER_CHANGED);
    renderPage('reaper', {}, '');
    await waitFor(() => expect(main()).not.toBeNull());
    expect(mainName()).toBe('Cold read');
  });

  it('a return to a chapter address (Back to Booth, history Back) keeps Cold read', async () => {
    renderPage();
    await ready();
    await chooseCold();
    cleanup();
    renderPage();
    await waitFor(() => expect(mainName()).toBe('Cold read'));
  });

  it('a chapter change after the narrator stopped the cold read says nothing, though the host is still ending it', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(main()));
    await settle();
    page.holdStops();
    await act(async () => void fireEvent.click(main()));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Next chapter/ })));
    await settle();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).not.toContain(COLD_READ_CHAPTER_CHANGED);
  });

  it('the keys say what Space does in the chosen mode', async () => {
    renderPage();
    await ready();
    const keys = async () => {
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
      const text = document.querySelector('[data-keys-for*="record"]')!.textContent;
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Keys' })));
      return text;
    };
    expect(await keys()).toContain('Record');
    await chooseCold();
    expect(await keys()).toContain('Cold read');
  });

  it('a chapter change with only the mode chosen says nothing', async () => {
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Next chapter/ })));
    await settle();
    await waitFor(() => expect(mainName()).toBe('Cold read'));
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).not.toContain(COLD_READ_CHAPTER_CHANGED);
  });

  it('the same press once the window has passed starts a cold read', async () => {
    const page = renderPage();
    await ready();
    await stopTheColdRead(page);
    skipStartGuard();
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStart).toHaveBeenCalledTimes(2);
  });
});

// #3657: a voice is shown before the DAW has answered for it, so a press of Record meanwhile waits for that answer.
describe('record-pressed-while-a-voice-choice-is-out', () => {
  // A word chosen over recorded audio: the press is a punch, which sets the passage's own voice before it starts.
  const punch: Partial<NarrationApi> = {
    boothPunchTarget: async () => ({ outcome: 'found', start: 5, end: 6, trackGuid: '{T}', trackName: 'Narrator' }),
    boothVoiceSet: async () => ({ outcome: 'selected', trackGuid: '{T}', armed: true }),
  };

  /** The page with a choice out, Record pressed (on a chosen word, when `chosenWord`), and the way to answer the choice. */
  async function pressed(chosenWord: boolean) {
    let answer: (accepted: boolean) => void = () => {};
    held.out = new Promise<boolean>((resolve) => (answer = resolve));
    const page = renderPage('reaper', chosenWord ? punch : {});
    await ready();
    skipStartGuard();
    if (chosenWord) for (const key of ['ArrowRight', 'ArrowDown']) await act(async () => void fireEvent.keyDown(document.body, { key, code: key }));
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.recordStart).not.toHaveBeenCalled();
    const answered = async (accepted: boolean) => {
      held.out = null;
      await act(async () => answer(accepted));
      await settle();
    };
    return { ...page, answered };
  }

  it.each([false, true])('starts the take once the choice is accepted (a chosen word: %s)', async (chosenWord) => {
    const page = await pressed(chosenWord);
    await page.answered(true);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  it.each([false, true])('still starts the take when the choice is refused, on the voice the project has (a chosen word: %s, #5055)', async (chosenWord) => {
    const page = await pressed(chosenWord);
    await page.answered(false);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  const said = (page: Awaited<ReturnType<typeof pressed>>) => page.overlay.getSnapshot().toasts.map((toast) => toast.text);
  const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '');

  it.each([
    ['another track', '{H}', ['Recording on Narrator. Hero could not be set.']],
    // The host kept the choice before the DAW answered for it: the take is on Hero, so nothing is said (#5055).
    ['the voice asked for', '{11111111-1111-4111-8111-111111111111}', []],
  ])('says which voice the take is on from the start’s own answer: %s', async (_name, askedGuid, sentences) => {
    held.voices = { asked: 'Hero', askedGuid };
    const page = await pressed(false);
    await page.answered(false);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(said(page).map(plain)).toEqual(sentences));
  });

  it('says nothing of a voice with a later take where the press that gave it up started none', async () => {
    held.voices = { asked: 'Hero', askedGuid: '{H}' };
    const page = await pressed(false);
    page.recordStart.mockResolvedValueOnce({ ok: false, changed: false, message: 'No track is armed.', undoSteps: 0 });
    await page.answered(false);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    held.voices = null;
    skipStartGuard();
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(2));
    await settle();
    expect(said(page).map(plain)).not.toContain('Recording on Narrator. Hero could not be set.');
  });

  it('waits one second for a voice, then starts the take without it, and the next press starts as usual (#5055)', async () => {
    held.voices = { asked: 'Hero', askedGuid: '{H}' };
    const page = await pressed(false);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1), { timeout: 2500 });
    await waitFor(() => expect(said(page).map(plain)).toContain('Recording on Narrator. Hero could not be set.'));
    held.out = null;
    skipStartGuard();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Stop$/ })));
    await settle();
    // What was said of that take's voice goes with the take.
    expect(said(page).map(plain)).not.toContain('Recording on Narrator. Hero could not be set.');
    skipStartGuard();
    await act(async () => void fireEvent.click(main()));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(2));
  });

  // Cold read cannot be chosen once a take is starting (#4380): the choice is locked, and the mode switch changes nothing.
  const coldChoice = async () => {
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const group = await screen.findByRole('radiogroup', { name: 'Main button' });
    return within(group).getByRole('radio', { name: 'Cold read' }) as HTMLInputElement;
  };
  const locked = (radio: HTMLInputElement) => radio.disabled || radio.getAttribute('aria-disabled') === 'true';

  it.each([false, true])('does not offer Cold read while a press waits for the choice (a chosen word: %s)', async (chosenWord) => {
    const page = await pressed(chosenWord);
    expect(locked(await coldChoice())).toBe(true);
    await page.answered(true);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  it('does not offer Cold read while the chosen word is looked up, nor lets the mode switch change it', async () => {
    let found: () => void = () => {};
    const boothPunchTarget = () =>
      new Promise<Awaited<ReturnType<NarrationApi['boothPunchTarget']>>>((resolve) => {
        found = () => resolve({ outcome: 'found', start: 5, end: 6, trackGuid: '{T}', trackName: 'Narrator' });
      });
    const page = renderPage('reaper', { ...punch, boothPunchTarget });
    await ready();
    skipStartGuard();
    for (const key of ['ArrowRight', 'ArrowDown']) await act(async () => void fireEvent.keyDown(document.body, { key, code: key }));
    await act(async () => void fireEvent.click(main()));
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space', ctrlKey: true, altKey: true }));
    expect(mainName()).toBe('Record');
    expect(page.teleprompterStart).not.toHaveBeenCalled();
    expect(locked(await coldChoice())).toBe(true);
    await act(async () => found());
    await settle();
  });

  it('answers a late-handled second press over an R take that is starting, rather than taking it as a new one (#5206)', async () => {
    let answer: (accepted: boolean) => void = () => {};
    held.out = new Promise<boolean>((resolve) => (answer = resolve));
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await settle();
    // Made half a second after R, handled 1.1 s after it.
    const late = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1100);
    await latePress(600, main());
    late.mockRestore();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(MODE_SETTLED);
    await act(async () => answer(true));
    await settle();
  });

  it('starts no cold read from the main button while an R take is starting in Cold read mode', async () => {
    let answer: (accepted: boolean) => void = () => {};
    held.out = new Promise<boolean>((resolve) => (answer = resolve));
    const page = renderPage();
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await settle();
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(page.teleprompterStart).not.toHaveBeenCalled();
    // The press is answered, never silent.
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(MODE_SETTLED);
    // Both Main button choices say why they are off.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    const choices = within(await screen.findByRole('radiogroup', { name: 'Main button' })).getAllByRole('radio');
    for (const choice of choices) {
      const described = (choice.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
      expect(described).toContain(MODE_SETTLED);
    }
    held.out = null;
    await act(async () => answer(true));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  // #4355 with #4380: R's take in Cold read mode is called off by a later press of the main button, as in Record mode.
  it('calls off an R take still starting in Cold read mode, from the main button more than a second later', async () => {
    const page = renderPage();
    page.recordStart.mockImplementation(() => new Promise(() => {}));
    await ready();
    await chooseCold();
    await act(async () => void fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' }));
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
    const later = Date.now() + 2000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    await act(async () => void fireEvent.click(main()));
    await settle();
    clock.mockRestore();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(START_CALLED_OFF_SENT('REAPER'));
    expect(page.teleprompterStart).not.toHaveBeenCalledWith(expect.objectContaining({ coldRead: true }));
  });

  it('a punch called off while its passage voice is being set holds the voice no longer', async () => {
    const page = renderPage('reaper', { ...punch, boothVoiceSet: () => new Promise<never>(() => {}) });
    await ready();
    skipStartGuard();
    for (const key of ['ArrowRight', 'ArrowDown']) await act(async () => void fireEvent.keyDown(document.body, { key, code: key }));
    await act(async () => void fireEvent.click(main()));
    await settle();
    expect(held.punchStarting?.()).toBe(true);
    const later = Date.now() + 2000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    await act(async () => void fireEvent.keyDown(document.body, { key: ' ', code: 'Space' }));
    await settle();
    clock.mockRestore();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(START_CALLED_OFF);
    expect(held.punchStarting?.()).toBe(false);
  });

  it('says the Main button choices wait for the cold read while one runs', async () => {
    renderPage();
    await ready();
    await pressToggle();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
    for (const choice of within(await screen.findByRole('radiogroup', { name: 'Main button' })).getAllByRole('radio')) {
      const described = (choice.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
      expect(described).toContain(COLD_SETTLED);
    }
  });
});

// #4614: while a cold read starts, the button is busy and a press calls it off, whatever the host already says of the session.
describe('a-cold-read-that-is-slow-to-start', () => {
  const pastGuard = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1100))));
  const press = async () => {
    await act(async () => void fireEvent.click(main()));
    await settle();
  };
  async function started(at: 'before' | 'starting', ignoresStop = false) {
    const page = renderPage();
    await ready();
    const release = page.holdStarts(at, ignoresStop);
    await pressToggle();
    return { page, release };
  }
  const offAndQuiet = async (page: ReturnType<typeof renderPage>) => {
    await waitFor(() => expect(mainName()).toBe('Cold read'));
    expect(main().getAttribute('aria-busy')).not.toBe('true');
    expect(page.phase()).not.toMatch(/^(starting|running)$/);
    expect(page.teleprompterStart).toHaveBeenCalledTimes(1);
    expect(page.overlay.getSnapshot().toasts.filter((toast) => /did not start/.test(toast.text))).toEqual([]);
  };

  it('stays busy once the host says it is starting, and a press ends that session', async () => {
    const { page, release } = await started('starting');
    expect(main().getAttribute('aria-label')).toBe('Cold read, starting. Press to call it off');
    expect(mainName()).toBe('Cold read');
    await pastGuard();
    await press();
    expect(page.teleprompterStop).toHaveBeenCalled();
    await release();
    await settle();
    await offAndQuiet(page);
  });

  it('called off before the host says anything, is stopped as soon as the host says it', async () => {
    const { page, release } = await started('before');
    await pastGuard();
    await press();
    await release();
    await settle();
    await offAndQuiet(page);
  });

  it.each(['before', 'starting'] as const)('called off %s, is still stopped when the host ignored the stop because its sidecar was not up yet', async (at) => {
    const { page, release } = await started(at, true);
    await pastGuard();
    await press();
    await release();
    await settle();
    await offAndQuiet(page);
  });

  it('at its limit ends the session the host still says is starting, as a second press would', async () => {
    const page = renderPage();
    await ready();
    const release = page.holdStarts('starting');
    await chooseCold();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await act(async () => void fireEvent.click(main()));
      await act(async () => void (await vi.advanceTimersByTimeAsync(46_000)));
      expect(mainName()).toBe('Cold read');
      expect(main().getAttribute('aria-busy')).not.toBe('true');
      expect(page.phase()).toBe('stopped');
      await release();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a second press of a double press handled late by a busy page calls nothing off (#5196)', async () => {
    const { page, release } = await started('before');
    await pastGuard();
    await latePress(1000, main());
    await settle();
    expect(main().getAttribute('aria-busy')).toBe('true');
    await latePress(100, main());
    await settle();
    await release();
    await settle();
    await offAndQuiet(page);
  });

  it('pressed again while the called-off one is still out, then called off too, never asks for a second start', async () => {
    const { page, release } = await started('before');
    await pastGuard();
    await press();
    await pastGuard();
    await press();
    await pastGuard();
    await press();
    await release();
    await settle();
    await offAndQuiet(page);
  });
});

describe('a press refused because REAPER is off never puts the dialog over a cold read (#5046)', () => {
  it('opens the dialog before the cold read, and only says it while one runs', async () => {
    const page = renderPage('reaper-off');
    await screen.findByText('Nobody', { exact: false });
    const press = () => act(async () => void page.overlay.toast('REAPER is not answering.', { tone: 'error', code: 'daw_off' }));
    const closeDialog = async () => {
      await act(async () => void fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' })));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    // A press opens the connect dialog while the narrator is not reading.
    // The connect notice is up once its state is said.
    await waitFor(() => expect(page.overlay.getSnapshot().toasts.some((toast) => toast.topic === 'daw-connection')).toBe(true), { timeout: 5000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    await press();
    await screen.findByRole('dialog');
    await closeDialog();
    await chooseCold();
    await act(async () => void fireEvent.click(main()));
    await settle();
    await waitFor(() => expect(mainName()).toBe('Stop'));
    await press();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(page.overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain('REAPER is not answering.');
  });
});
