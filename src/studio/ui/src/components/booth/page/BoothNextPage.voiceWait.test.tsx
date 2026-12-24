// @vitest-environment jsdom
// #3657: a voice is shown before the DAW has answered for it, so a press of Record meanwhile waits for that answer. These hold the answer and drive the
// press through the real page.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/hostWindow', () => ({ toggleFullscreen: vi.fn(async () => true), exitFullscreen: vi.fn(async () => {}) }));
const held = vi.hoisted(() => ({ out: null as Promise<boolean> | null }));
vi.mock('../voices/useBoothVoices', async (original) => {
  const actual = await original<typeof import('../voices/useBoothVoices')>();
  return {
    ...actual,
    useBoothVoices: (options: Parameters<typeof actual.useBoothVoices>[0]) => ({ ...actual.useBoothVoices(options), whenChosen: () => held.out }),
  };
});
vi.mock('../takeTone', async (original) => ({ ...(await original<typeof import('../takeTone')>()), playTakeTone: vi.fn(async () => {}) }));

import type { TeleprompterEvent, TeleprompterStartOptions } from '../../../api/contracts/teleprompter';
import { createOverlayService } from '../../../overlay/overlayService';
import type { NarrationApi, TeleprompterState } from '../../../types';
import { forgetAppTake, skipStartGuard } from '../record/useRecordControl';
import { BoothNextPage } from './BoothNextPage';
import { BoothHost, dawFor, newJournal, pageApi } from './testPage';

beforeEach(() => forgetAppTake());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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
  const teleprompterStart = vi.fn(async (options: TeleprompterStartOptions) => {
    publish({ phase: 'starting', chapter: 'c1', engine: 'whisper', coldRead: Boolean(options.coldRead), position: null });
    publish({ phase: 'running' });
    hear(SCRIPT);
    if (options.startWord) hear(heardAt(options.startWord));
    return { status: 'started' as const };
  });
  // While `holdStop` is on, a stop says `stopping` and ends only at `finishStop`, as a sidecar still decoding what it heard does.
  let holdStop = false;
  const teleprompterStop = vi.fn(async () => {
    if (state.phase !== 'running' && state.phase !== 'starting') return;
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
    teleprompterStart,
    teleprompterStop,
    teleprompterSaveFlags,
    hear: (event: TeleprompterEvent) => act(() => hear(event)),
    holdStops: () => void (holdStop = true),
    finishStop,
  };
}

function renderPage(setup: Parameters<typeof dawFor>[0] = 'reaper') {
  const host = fakeHost();
  const daw = dawFor(setup);
  const recordStart = vi.spyOn(daw, 'recordStart');
  const navigate = vi.fn();
  const overlay = createOverlayService();
  const api = pageApi({ passageMapRecordRun: async () => {}, ...host.api } as Partial<NarrationApi>);
  const journal = newJournal();
  const tree = (projectFolder: string) => (
    <BoothHost api={api} daw={daw} journal={journal} overlay={overlay}>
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
const chooseCold = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Record options' })));
  const group = await screen.findByRole('radiogroup', { name: 'Main button' });
  await act(async () => void fireEvent.click(within(group).getByRole('radio', { name: 'Cold read' })));
  await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' }));
  await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Main button' })).toBeNull());
  // The narrator's own key after the choice is not the same gesture as the click on the radio (#4268): a pause, as `skipStartGuard` stands for.
  skipStartGuard();
};
describe('Record pressed while a voice choice is out', () => {
  /** The page with a choice out, Record pressed, and the way to answer the choice. */
  async function pressed() {
    let answer: (accepted: boolean) => void = () => {};
    held.out = new Promise<boolean>((resolve) => (answer = resolve));
    const page = renderPage();
    await ready();
    skipStartGuard();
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

  it('starts the take once the choice is accepted', async () => {
    const page = await pressed();
    await page.answered(true);
    await waitFor(() => expect(page.recordStart).toHaveBeenCalledTimes(1));
  });

  it('starts no take when the choice is refused', async () => {
    const page = await pressed();
    await page.answered(false);
    expect(page.recordStart).not.toHaveBeenCalled();
  });

  it('starts no take when Cold read was chosen during the wait', async () => {
    const page = await pressed();
    await chooseCold();
    await page.answered(true);
    expect(page.recordStart).not.toHaveBeenCalled();
  });
});
